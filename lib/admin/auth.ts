import "server-only";
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { connection, NextResponse, type NextRequest } from "next/server";
import * as oidc from "openid-client";
import { cache } from "react";
import { recordAudit } from "@/lib/admin/audit";
import { roleFromClaims, type AdminRole } from "@/lib/admin/roles";
import { isUuid } from "@/lib/admin/validation";
import { log, type LogFields } from "@/lib/log";
import { queryRows, withTransaction } from "@/lib/postgres";
import { throttledLog } from "@/lib/throttled-log";

export type AdminSession = {
  id: string;
  displayName: string;
  email: string | null;
  role: AdminRole;
};

type AdminAuthSettings = {
  tenantId: string;
  clientId: string;
  clientSecret: string;
  issuer: URL;
  origin: string;
  callbackUrl: string;
  secure: boolean;
};

type SignInTransaction = {
  state: string;
  nonce: string;
  codeVerifier: string;
  expiresAt: number;
};

const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const transactionLifetime = 10 * 60;
const transactionContext = Buffer.from("kb-admin-sign-in");
const sessionLifetime = 60 * 60;
const responseHeaders = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
};

/**
 * Says which setting turned sign-in off, at most once a minute per problem, so an operator can fix
 * it. Names the variable and the rule it breaks, never its value: the secret must not be logged.
 */
function rejectSettings(problem: string): null {
  throttledLog("error", `Admin sign-in is off: ${problem}`);
  return null;
}

function readSettings(): AdminAuthSettings | null {
  const tenantId = process.env.ENTRA_TENANT_ID?.trim().toLowerCase();
  const clientId = process.env.ENTRA_CLIENT_ID?.trim().toLowerCase();
  const clientSecret = process.env.ENTRA_CLIENT_SECRET;
  const configuredOrigin = process.env.ADMIN_ORIGIN?.trim();
  if (!tenantId || !clientId || !clientSecret?.trim() || !configuredOrigin) {
    const settings = { ENTRA_TENANT_ID: tenantId, ENTRA_CLIENT_ID: clientId, ENTRA_CLIENT_SECRET: clientSecret?.trim(), ADMIN_ORIGIN: configuredOrigin };
    const missing = Object.entries(settings).filter(([, value]) => !value).map(([name]) => name);
    // None set is a site without sign-in, such as local development: nothing to report.
    if (missing.length === Object.keys(settings).length) return null;
    return rejectSettings(`${missing.join(", ")} ${missing.length > 1 ? "are" : "is"} not set.`);
  }
  if (!isUuid(tenantId)) return rejectSettings("ENTRA_TENANT_ID is not a GUID.");
  if (!isUuid(clientId)) return rejectSettings("ENTRA_CLIENT_ID is not a GUID.");

  let url: URL;
  try {
    url = new URL(configuredOrigin);
  } catch {
    return rejectSettings("ADMIN_ORIGIN is not a URL.");
  }
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    return rejectSettings("ADMIN_ORIGIN must be an origin only, with no path, query, fragment or user name.");
  }
  const secure = url.protocol === "https:";
  const loopback = url.hostname === "localhost" || url.hostname === "[::1]" || /^127\.\d+\.\d+\.\d+$/.test(url.hostname);
  if (!secure && (url.protocol !== "http:" || !loopback)) {
    return rejectSettings("ADMIN_ORIGIN must use https, or http on a loopback address.");
  }

  return {
    tenantId,
    clientId,
    clientSecret,
    issuer: new URL(`https://login.microsoftonline.com/${tenantId}/v2.0`),
    origin: url.origin,
    callbackUrl: new URL("/api/admin/auth/callback", url.origin).href,
    secure,
  };
}

export function isAdminAuthConfigured(): boolean {
  return readSettings() !== null;
}

export function isAdminOrigin(request: Request): boolean {
  return request.headers.get("origin") === readSettings()?.origin;
}

function cookieName(settings: AdminAuthSettings, kind: "session" | "sign-in"): string {
  return `${settings.secure ? "__Host-" : ""}kb-admin-${kind}`;
}

function cookieOptions(settings: AdminAuthSettings) {
  return { httpOnly: true, secure: settings.secure, sameSite: "lax" as const, path: "/" };
}

/**
 * Whether the request carries something shaped like an admin session cookie, under either of its
 * names, without reading the settings or the database. Only for cheap decisions that don't grant
 * anything, such as not counting article views by signed-in staff: never use it for access.
 */
export function hasAdminSessionCookie(request: Pick<NextRequest, "cookies">): boolean {
  return ["__Host-kb-admin-session", "kb-admin-session"].some((name) => validCookie(request.cookies.get(name)?.value));
}

function digest(token: string): Buffer {
  return createHash("sha256").update(token).digest();
}

function validCookie(token: string | undefined): token is string {
  return token !== undefined && tokenPattern.test(token);
}

// Sign-in transactions live in an encrypted cookie, so starting a sign-in stores nothing on the
// server and a flood of requests can neither grow a table nor lock administrators out.
function transactionKey(settings: AdminAuthSettings): Buffer {
  return Buffer.from(hkdfSync("sha256", settings.clientSecret, settings.clientId, transactionContext, 32));
}

export function sealTransaction(settings: AdminAuthSettings, transaction: SignInTransaction): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", transactionKey(settings), iv).setAAD(transactionContext);
  const sealed = Buffer.concat([cipher.update(JSON.stringify(transaction), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), sealed]).toString("base64url");
}

export function openTransaction(settings: AdminAuthSettings, value: string | undefined): SignInTransaction | null {
  if (!value || value.length > 1024 || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  const sealed = Buffer.from(value, "base64url");
  if (sealed.length <= 28) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", transactionKey(settings), sealed.subarray(0, 12))
      .setAAD(transactionContext)
      .setAuthTag(sealed.subarray(12, 28));
    const text = Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]).toString("utf8");
    const { state, nonce, codeVerifier, expiresAt } = JSON.parse(text) as Partial<SignInTransaction>;
    if (!validCookie(state) || typeof nonce !== "string" || typeof codeVerifier !== "string") return null;
    if (typeof expiresAt !== "number" || expiresAt <= Date.now()) return null;
    return { state, nonce, codeVerifier, expiresAt };
  } catch {
    return null;
  }
}

/**
 * The signed-in admin session for this request's cookie, or null. React's cache() runs the lookup
 * once per server render, however many checks on the page ask for it. Server actions and route
 * handlers are not a render, so there each call looks the session up again.
 */
export const getAdminSession = cache(async (): Promise<AdminSession | null> => {
  const cookieStore = await cookies();
  const settings = readSettings();
  if (!settings) return null;
  const token = cookieStore.get(cookieName(settings, "session"))?.value;
  if (!validCookie(token)) return null;

  const [session] = await queryRows<AdminSession>(
    `SELECT a.id, a.display_name AS "displayName", a.email, a.role
       FROM admin_sessions s
       JOIN admin_accounts a ON a.id = s.account_id
      WHERE s.token_hash = $1 AND a.tenant_id = $2 AND s.role = a.role AND s.expires_at > NOW()`,
    [digest(token), settings.tenantId],
  );
  return session ?? null;
});

/**
 * For server actions: a failed session lookup (e.g. the database is down) returns undefined,
 * so the action can show a normal form error. It never grants access.
 */
export async function readAdminSession(): Promise<AdminSession | null | undefined> {
  try {
    return await getAdminSession();
  } catch (error) {
    log("error", "Admin session lookup failed.", { error });
    return undefined;
  }
}

let providerPromise: Promise<oidc.Configuration> | undefined;

function getProvider(settings: AdminAuthSettings): Promise<oidc.Configuration> {
  if (!providerPromise) {
    providerPromise = oidc.discovery(settings.issuer, settings.clientId, settings.clientSecret)
      .then((configuration) => {
        oidc.enableNonRepudiationChecks(configuration);
        return configuration;
      })
      .catch((error: unknown) => {
        providerPromise = undefined;
        throw error;
      });
  }
  return providerPromise;
}

function redirect(location: string): NextResponse {
  return new NextResponse(null, {
    status: 303,
    headers: { ...responseHeaders, Location: location },
  });
}

function signInRedirect(error?: "sign-in" | "access-denied"): NextResponse {
  return redirect(error ? `/admin?error=${error}` : "/admin");
}

/**
 * What to log about a failed sign-in: the error class, OAuth error and Entra's description, which
 * starts with an AADSTS code such as "AADSTS7000222: The provided client secret keys ... are
 * expired", Entra's numeric error codes and trace and correlation IDs. Never the authorization
 * response, tokens or claims; lib/log.ts also masks any email address in the description.
 */
export function signInErrorFields(error: unknown): LogFields {
  if (!(error instanceof Error)) return { errorClass: typeof error };
  const fields: LogFields = { errorClass: error.name };
  const details = error as Error & { code?: unknown; error?: unknown; error_description?: unknown; status?: unknown };
  if (typeof details.code === "string") fields.errorCode = details.code;
  if (typeof details.error === "string") fields.oauthError = details.error;
  if (typeof details.error_description === "string") fields.errorDescription = details.error_description;
  if (typeof details.status === "number") fields.status = details.status;

  if (error instanceof oidc.ResponseBodyError) {
    // Entra's token endpoint error body. Pick the identifiers; leave the rest.
    const { error_codes: codes, trace_id: traceId, correlation_id: correlationId } = error.cause;
    if (Array.isArray(codes)) fields.entraErrorCodes = codes.filter((code) => typeof code === "number").slice(0, 10);
    if (typeof traceId === "string" && isUuid(traceId)) fields.traceId = traceId;
    if (typeof correlationId === "string" && isUuid(correlationId)) fields.correlationId = correlationId;
  } else if (!(error instanceof oidc.AuthorizationResponseError)) {
    // Other failures, such as discovery that could not reach Microsoft or an ID token check.
    // An AuthorizationResponseError's message says nothing more than its error and description.
    fields.errorMessage = error.message;
    if (error.cause instanceof Error) fields.cause = error.cause;
  }
  return fields;
}

function clearCookie(
  response: NextResponse,
  settings: AdminAuthSettings,
  kind: "session" | "sign-in",
): void {
  response.cookies.set(cookieName(settings, kind), "", { ...cookieOptions(settings), maxAge: 0 });
}

export async function startAdminSignIn(): Promise<NextResponse> {
  // Standalone images can be built before Entra environment variables are supplied.
  await connection();
  const settings = readSettings();
  if (!settings) return signInRedirect("sign-in");

  try {
    const provider = await getProvider(settings);
    const state = oidc.randomState();
    const nonce = oidc.randomNonce();
    const codeVerifier = oidc.randomPKCECodeVerifier();
    const challenge = await oidc.calculatePKCECodeChallenge(codeVerifier);
    const destination = oidc.buildAuthorizationUrl(provider, {
      redirect_uri: settings.callbackUrl,
      response_type: "code",
      response_mode: "query",
      scope: "openid profile email",
      code_challenge: challenge,
      code_challenge_method: "S256",
      nonce,
      state,
    });

    const transaction = { state, nonce, codeVerifier, expiresAt: Date.now() + transactionLifetime * 1000 };
    const response = redirect(destination.href);
    response.cookies.set(cookieName(settings, "sign-in"), sealTransaction(settings, transaction), {
      ...cookieOptions(settings),
      maxAge: transactionLifetime,
    });
    return response;
  } catch (error) {
    log("warn", "Could not start admin sign-in.", signInErrorFields(error));
    return signInRedirect("sign-in");
  }
}

function optionalText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** Ends every session of the account, and the browser's previous session, which may be another account's. */
async function revokeAccountSessions(tenantId: string, objectId: string, previousTokenHash: Buffer | null): Promise<void> {
  await queryRows(
    `DELETE FROM admin_sessions s USING admin_accounts a
      WHERE s.account_id = a.id AND ((a.tenant_id = $1 AND a.object_id = $2) OR s.token_hash = $3)`,
    [tenantId, objectId, previousTokenHash],
  );
}

export async function finishAdminSignIn(request: NextRequest): Promise<NextResponse> {
  await connection();
  const settings = readSettings();
  if (!settings) return signInRedirect("sign-in");

  // Use the registered callback URI even when the app is behind a reverse proxy.
  const callback = new URL(settings.callbackUrl);
  callback.search = request.nextUrl.search;
  const transaction = openTransaction(settings, request.cookies.get(cookieName(settings, "sign-in"))?.value);
  if (!transaction || callback.searchParams.get("state") !== transaction.state) {
    // Usually a sign-in that took longer than 10 minutes, or a callback opened twice. Anyone can
    // call this address, so log it at most once a minute. A failure after this point stays a
    // log line per sign-in: it needs a sealed sign-in cookie, and it reports Microsoft's errors,
    // such as an expired client secret, which repeated rejections here must not hide.
    throttledLog("warn", "Could not finish admin sign-in.", {
      reason: transaction ? "The callback's state does not match the sign-in in progress." : "No sign-in in progress.",
    });
    return signInRedirect("sign-in");
  }

  // Entra accepts each authorization code once, and the cookie is cleared either way.
  let response: NextResponse;
  try {
    response = await grantAdminSession(request, settings, callback, transaction);
  } catch (error) {
    log("warn", "Could not finish admin sign-in.", signInErrorFields(error));
    response = signInRedirect("sign-in");
  }
  clearCookie(response, settings, "sign-in");
  return response;
}

async function grantAdminSession(
  request: NextRequest,
  settings: AdminAuthSettings,
  callback: URL,
  transaction: SignInTransaction,
): Promise<NextResponse> {
  const provider = await getProvider(settings);
  const tokens = await oidc.authorizationCodeGrant(provider, callback, {
    pkceCodeVerifier: transaction.codeVerifier,
    expectedNonce: transaction.nonce,
    expectedState: transaction.state,
    idTokenExpected: true,
  });
  const claims = tokens.claims();
  if (
    !claims ||
    claims.iss !== settings.issuer.href ||
    claims.aud !== settings.clientId ||
    claims.tid !== settings.tenantId ||
    typeof claims.oid !== "string" ||
    !isUuid(claims.oid)
  ) {
    log("warn", "Could not finish admin sign-in.", {
      reason: "The ID token's issuer, audience, tenant or object ID does not match this app.",
    });
    return signInRedirect("sign-in");
  }

  const now = Date.now();
  const expiresAt = new Date(Math.min(now + sessionLifetime * 1000, claims.exp * 1000));
  const maxAge = Math.floor((expiresAt.getTime() - now) / 1000);
  if (!Number.isSafeInteger(claims.exp) || !Number.isFinite(maxAge) || maxAge <= 0) {
    log("warn", "Could not finish admin sign-in.", { reason: "The ID token has expired or has no valid expiry." });
    return signInRedirect("sign-in");
  }

  const previousToken = request.cookies.get(cookieName(settings, "session"))?.value;
  const previousTokenHash = validCookie(previousToken) ? digest(previousToken) : null;

  // KB.Admin, then KB.Editor, then KB.StudentWorker: the first the account holds.
  const role = roleFromClaims(claims.roles);
  if (!role) {
    // Expected for people without a role assignment; logged so "access denied" reports can be confirmed.
    log("info", "Admin sign-in denied: the account has none of the KB.Admin, KB.Editor and KB.StudentWorker app roles.");
    // The browser's previous session ends too, so a shared computer shows the denial rather than
    // the admin area of whoever signed in there before.
    await revokeAccountSessions(settings.tenantId, claims.oid, previousTokenHash);
    const response = signInRedirect("access-denied");
    clearCookie(response, settings, "session");
    return response;
  }

  const email = optionalText(claims.email) ?? optionalText(claims.preferred_username);
  // Without a name claim the account shows its email address in the admin area. The audit log
  // never stores it: recordAudit() records such a person as "Unnamed account" (auditPersonName()).
  const displayName = optionalText(claims.name) ?? email ?? "Knowledge base editor";
  const token = randomBytes(32).toString("base64url");

  await saveAdminSignIn({
    tenantId: settings.tenantId,
    objectId: claims.oid,
    displayName,
    email,
    role,
    tokenHash: digest(token),
    previousTokenHash,
    expiresAt,
  });

  const response = signInRedirect();
  response.cookies.set(cookieName(settings, "session"), token, {
    ...cookieOptions(settings),
    expires: expiresAt,
    maxAge: Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000)),
  });
  return response;
}

type AdminSignIn = {
  tenantId: string;
  objectId: string;
  displayName: string;
  email: string | null;
  role: AdminSession["role"];
  tokenHash: Buffer;
  previousTokenHash: Buffer | null;
  expiresAt: Date;
};

/**
 * Creates or updates the account and starts its session, ending every account's expired sessions
 * (the only cleanup of admin_sessions), the browser's previous session and this account's sessions
 * granted under another role. A first sign-in and a role change from Entra are recorded in the
 * audit log, without the email address.
 */
export async function saveAdminSignIn(signIn: AdminSignIn): Promise<void> {
  const { tenantId, objectId, displayName, email, role, tokenHash, previousTokenHash, expiresAt } = signIn;
  await withTransaction(async (client) => {
    const { rows: [prior] } = await client.query<{ role: AdminSession["role"] }>(
      "SELECT role FROM admin_accounts WHERE tenant_id = $1 AND object_id = $2 FOR UPDATE",
      [tenantId, objectId],
    );
    const { rows: [account] } = await client.query<{ id: string; created: boolean }>(
      `INSERT INTO admin_accounts (tenant_id, object_id, display_name, email, role)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (tenant_id, object_id) DO UPDATE SET
         display_name = EXCLUDED.display_name, email = EXCLUDED.email, role = EXCLUDED.role, last_login_at = NOW()
       RETURNING id::text, (xmax = 0) AS created`,
      [tenantId, objectId, displayName, email, role],
    );
    await client.query(
      `DELETE FROM admin_sessions
       WHERE expires_at <= NOW() OR token_hash = $1 OR (account_id = $2 AND role <> $3)`,
      [previousTokenHash, account.id, role],
    );
    await client.query(
      "INSERT INTO admin_sessions (token_hash, account_id, role, expires_at) VALUES ($1, $2, $3, $4)",
      [tokenHash, account.id, role, expiresAt],
    );

    const actor = { id: account.id, displayName, role };
    if (account.created) {
      await recordAudit(client, actor, {
        action: "account.created", entityId: account.id, entityLabel: displayName, details: { role },
      });
    } else if (prior && prior.role !== role) {
      await recordAudit(client, actor, {
        action: "account.role_changed",
        entityId: account.id,
        entityLabel: displayName,
        details: { role: { from: prior.role, to: role } },
      });
    }
  });
}

export async function signOutAdmin(request: NextRequest): Promise<NextResponse> {
  const settings = readSettings();
  if (!settings || request.headers.get("origin") !== settings.origin) {
    return new NextResponse(null, { status: 403, headers: responseHeaders });
  }

  const token = request.cookies.get(cookieName(settings, "session"))?.value;
  if (validCookie(token)) {
    // Clear the cookie even when the database is down, so a shared browser is signed out.
    try {
      await queryRows("DELETE FROM admin_sessions WHERE token_hash = $1", [digest(token)]);
    } catch (error) {
      log("error", "Admin session revocation failed.", { error });
    }
  }

  const response = signInRedirect();
  clearCookie(response, settings, "session");
  return response;
}
