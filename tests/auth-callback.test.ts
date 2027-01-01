// The Microsoft sign-in callback: finishAdminSignIn with openid-client's token exchange and the
// database stubbed. These are the checks that guard the whole admin area.
import { createHash, randomBytes } from "node:crypto";
import { NextRequest } from "next/server";
import type { PoolClient } from "pg";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as oidc from "openid-client";
import { finishAdminSignIn, sealTransaction } from "@/lib/admin/auth";
import { queryRows, withTransaction } from "@/lib/postgres";
import { resetThrottledLogs } from "@/lib/throttled-log";

vi.mock("@/lib/postgres", () => ({ queryRows: vi.fn(), withTransaction: vi.fn() }));
vi.mock("next/server", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/server")>(),
  connection: vi.fn(async () => undefined),
}));
vi.mock("openid-client", async (importOriginal) => ({
  // The real error classes and helpers; only the calls to Microsoft are stubbed.
  ...await importOriginal<typeof import("openid-client")>(),
  discovery: vi.fn(async () => ({})),
  enableNonRepudiationChecks: vi.fn(),
  authorizationCodeGrant: vi.fn(),
}));

type Settings = Parameters<typeof sealTransaction>[0];

const tenantId = "0b5f2a7c-1d2e-4f30-9a8b-112233445566";
const clientId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const objectId = "12345678-90ab-cdef-1234-567890abcdef";
const origin = "https://kb.newhaven.edu";
const issuer = `https://login.microsoftonline.com/${tenantId}/v2.0`;

const settings: Settings = {
  tenantId,
  clientId,
  clientSecret: "test-secret",
  issuer: new URL(issuer),
  origin,
  callbackUrl: `${origin}/api/admin/auth/callback`,
  secure: true,
};

const transaction = {
  state: randomBytes(32).toString("base64url"),
  nonce: randomBytes(32).toString("base64url"),
  codeVerifier: randomBytes(32).toString("base64url"),
  expiresAt: Date.now() + 10 * 60 * 1000,
};

function claims(fields: Record<string, unknown> = {}) {
  return {
    iss: issuer,
    aud: clientId,
    tid: tenantId,
    oid: objectId,
    exp: Math.floor(Date.now() / 1000) + 3600,
    roles: ["KB.Editor"],
    name: "Pat Example",
    email: "pat.example@newhaven.edu",
    ...fields,
  };
}

function grantReturns(fields: Record<string, unknown> = {}) {
  vi.mocked(oidc.authorizationCodeGrant).mockResolvedValue({ claims: () => claims(fields) } as never);
}

function callback({
  state = transaction.state,
  signIn = sealTransaction(settings, transaction) as string | null,
  session = null as string | null,
  host = "kb.newhaven.edu",
} = {}) {
  const cookies = [signIn && `__Host-kb-admin-sign-in=${signIn}`, session && `__Host-kb-admin-session=${session}`].filter(Boolean);
  return new NextRequest(`https://${host}/api/admin/auth/callback?code=the-code&state=${state}`, {
    headers: cookies.length ? { cookie: cookies.join("; ") } : {},
  });
}

function setCookies(response: Response): Record<string, string> {
  return Object.fromEntries(response.headers.getSetCookie().map((cookie) => [cookie.slice(0, cookie.indexOf("=")), cookie]));
}

function expectRedirect(response: Response, location: string) {
  expect(response.status).toBe(303);
  expect(response.headers.get("location")).toBe(location);
  expect(response.headers.get("cache-control")).toBe("no-store");
}

function expectSignInCleared(response: Response) {
  expect(setCookies(response)["__Host-kb-admin-sign-in"]).toMatch(/^__Host-kb-admin-sign-in=;.*Max-Age=0/i);
}

/** The queries saveAdminSignIn ran in its transaction. */
let transactionQueries: { sql: string; values: unknown[] }[];

beforeEach(() => {
  vi.stubEnv("ENTRA_TENANT_ID", tenantId);
  vi.stubEnv("ENTRA_CLIENT_ID", clientId);
  vi.stubEnv("ENTRA_CLIENT_SECRET", "test-secret");
  vi.stubEnv("ADMIN_ORIGIN", origin);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  resetThrottledLogs();
  vi.mocked(queryRows).mockResolvedValue([]);
  transactionQueries = [];
  vi.mocked(withTransaction).mockImplementation(async (run) => {
    const client = {
      query: vi.fn(async (sql: string, values: unknown[]) => {
        transactionQueries.push({ sql, values });
        // An existing account whose role has not changed, so nothing is audited.
        if (sql.startsWith("SELECT role FROM admin_accounts")) return { rows: [{ role: "editor" }] };
        if (sql.includes("INSERT INTO admin_accounts")) return { rows: [{ id: "account-1", created: false }] };
        return { rows: [] };
      }),
    };
    return run(client as unknown as PoolClient);
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.mocked(queryRows).mockReset();
  vi.mocked(withTransaction).mockReset();
  vi.mocked(oidc.authorizationCodeGrant).mockReset();
  vi.restoreAllMocks();
});

const digest = (token: string) => createHash("sha256").update(token).digest();

describe("finishing a sign-in", () => {
  it("needs a sign-in in progress", async () => {
    const response = await finishAdminSignIn(callback({ signIn: null }));
    expectRedirect(response, "/admin?error=sign-in");
    expect(oidc.authorizationCodeGrant).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("needs the callback's state to match the sign-in in progress, and leaves that sign-in alone", async () => {
    const response = await finishAdminSignIn(callback({ state: randomBytes(32).toString("base64url") }));
    expectRedirect(response, "/admin?error=sign-in");
    expect(oidc.authorizationCodeGrant).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it("logs callbacks without a matching sign-in at most once a minute, but every failed token exchange", async () => {
    const warnings = () => vi.mocked(console.warn).mock.calls.map(([line]) => JSON.parse(String(line)));
    // Anyone can call the callback address, so repeated rejections must not flood the log.
    for (let call = 0; call < 5; call += 1) await finishAdminSignIn(callback({ signIn: null }));
    await finishAdminSignIn(callback({ state: "another-state" }));
    expect(warnings()).toHaveLength(1);
    expect(warnings()[0]).toMatchObject({ message: "Could not finish admin sign-in.", reason: "No sign-in in progress." });

    // Microsoft's errors, such as an expired client secret, are still logged each time.
    vi.mocked(oidc.authorizationCodeGrant).mockRejectedValue(new TypeError("fetch failed"));
    await finishAdminSignIn(callback());
    await finishAdminSignIn(callback());
    expect(warnings()).toHaveLength(3);
    expect(warnings()[2]).toMatchObject({ message: "Could not finish admin sign-in.", errorClass: "TypeError" });
  });

  it("refuses a sign-in cookie sealed with other credentials", async () => {
    const forged = sealTransaction({ ...settings, clientSecret: "other-secret" }, transaction);
    expectRedirect(await finishAdminSignIn(callback({ signIn: forged })), "/admin?error=sign-in");
    expect(oidc.authorizationCodeGrant).not.toHaveBeenCalled();
  });

  it("exchanges the code at the registered callback address with the sign-in's PKCE verifier, nonce and state", async () => {
    grantReturns();
    // Behind a reverse proxy the request may arrive on another host name.
    await finishAdminSignIn(callback({ host: "kb-app:3000" }));
    expect(oidc.authorizationCodeGrant).toHaveBeenCalledOnce();
    const [, url, checks] = vi.mocked(oidc.authorizationCodeGrant).mock.calls[0];
    expect(String(url)).toBe(`${origin}/api/admin/auth/callback?code=the-code&state=${transaction.state}`);
    expect(checks).toEqual({
      pkceCodeVerifier: transaction.codeVerifier,
      expectedNonce: transaction.nonce,
      expectedState: transaction.state,
      idTokenExpected: true,
    });
  });

  it("sends the person back to sign in when the token exchange fails, and clears the sign-in", async () => {
    vi.mocked(oidc.authorizationCodeGrant).mockRejectedValue(new TypeError("fetch failed"));
    const response = await finishAdminSignIn(callback());
    expectRedirect(response, "/admin?error=sign-in");
    expectSignInCleared(response);
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it.each([
    ["another issuer", { iss: "https://login.microsoftonline.com/common/v2.0" }],
    ["another audience", { aud: "ffffffff-bbbb-cccc-dddd-eeeeeeeeeeee" }],
    ["an audience list", { aud: [clientId] }],
    ["another tenant", { tid: "ffffffff-1d2e-4f30-9a8b-112233445566" }],
    ["no object ID", { oid: undefined }],
    ["an object ID that is not a GUID", { oid: "not-a-guid" }],
    ["an expired token", { exp: Math.floor(Date.now() / 1000) - 1 }],
    ["an expiry that is not a whole number", { exp: Date.now() / 1000 + 600.5 }],
    ["no expiry", { exp: undefined }],
  ])("refuses an ID token with %s", async (_, fields) => {
    grantReturns(fields);
    const response = await finishAdminSignIn(callback());
    expectRedirect(response, "/admin?error=sign-in");
    expectSignInCleared(response);
    expect(setCookies(response)["__Host-kb-admin-session"]).toBeUndefined();
    expect(withTransaction).not.toHaveBeenCalled();
    expect(queryRows).not.toHaveBeenCalled();
  });

  it("denies an account with none of the app roles and ends its sessions", async () => {
    grantReturns({ roles: ["Some.Other.Role"] });
    const response = await finishAdminSignIn(callback());
    expectRedirect(response, "/admin?error=access-denied");
    expectSignInCleared(response);
    expect(withTransaction).not.toHaveBeenCalled();
    expect(queryRows).toHaveBeenCalledOnce();
    const [sql, values] = vi.mocked(queryRows).mock.calls[0];
    expect(sql).toMatch(/DELETE FROM admin_sessions s USING admin_accounts a/);
    expect(values?.slice(0, 2)).toEqual([tenantId, objectId]);
  });

  it("ends the browser's previous session when an account without an app role signs in, so the denial shows", async () => {
    grantReturns({ roles: [] });
    const previous = randomBytes(32).toString("base64url");
    const response = await finishAdminSignIn(callback({ session: previous }));
    expectRedirect(response, "/admin?error=access-denied");
    expectSignInCleared(response);
    expect(setCookies(response)["__Host-kb-admin-session"]).toMatch(/^__Host-kb-admin-session=;.*Max-Age=0/i);
    expect(queryRows).toHaveBeenCalledOnce();
    expect(vi.mocked(queryRows).mock.calls[0][1]).toEqual([tenantId, objectId, digest(previous)]);
  });

  it("starts a session for an account with an app role and clears the sign-in", async () => {
    grantReturns();
    const response = await finishAdminSignIn(callback());
    expectRedirect(response, "/admin");
    expectSignInCleared(response);

    const cookie = setCookies(response)["__Host-kb-admin-session"];
    const token = /^__Host-kb-admin-session=([A-Za-z0-9_-]{43});/.exec(cookie)?.[1];
    expect(token).toBeDefined();
    expect(cookie).toMatch(/; HttpOnly/i);
    expect(cookie).toMatch(/; Secure/i);
    expect(cookie).toMatch(/; SameSite=lax/i);
    expect(cookie).toMatch(/; Path=\/(;|$)/);
    const maxAge = Number(/Max-Age=(\d+)/i.exec(cookie)?.[1]);
    expect(maxAge).toBeGreaterThan(3500);
    expect(maxAge).toBeLessThanOrEqual(3600);

    const account = transactionQueries.find(({ sql }) => sql.includes("INSERT INTO admin_accounts"));
    expect(account?.values).toEqual([tenantId, objectId, "Pat Example", "pat.example@newhaven.edu", "editor"]);
    const session = transactionQueries.find(({ sql }) => sql.includes("INSERT INTO admin_sessions"));
    expect(session?.values).toEqual([digest(token!), "account-1", "editor", expect.any(Date)]);
    // Only the digest is stored, never the token itself.
    expect(JSON.stringify(transactionQueries)).not.toContain(token);
  });

  it("ends the session cut short by the ID token's expiry", async () => {
    grantReturns({ exp: Math.floor(Date.now() / 1000) + 600 });
    const cookie = setCookies(await finishAdminSignIn(callback()))["__Host-kb-admin-session"];
    expect(Number(/Max-Age=(\d+)/i.exec(cookie)?.[1])).toBeLessThanOrEqual(600);
  });

  it("gives the account the first app role it holds: KB.Admin, then KB.Editor, then KB.StudentWorker", async () => {
    for (const [roles, role] of [
      [["KB.StudentWorker", "KB.Editor", "KB.Admin"], "admin"],
      [["KB.StudentWorker", "KB.Editor"], "editor"],
      [["KB.StudentWorker"], "student_worker"],
    ] as const) {
      transactionQueries = [];
      grantReturns({ roles });
      expectRedirect(await finishAdminSignIn(callback()), "/admin");
      expect(transactionQueries.find(({ sql }) => sql.includes("INSERT INTO admin_sessions"))?.values[2], roles.join()).toBe(role);
    }
  });

  it("ends the browser's previous session when someone signs in", async () => {
    grantReturns();
    const previous = randomBytes(32).toString("base64url");
    await finishAdminSignIn(callback({ session: previous }));
    const cleanup = transactionQueries.find(({ sql }) => sql.includes("DELETE FROM admin_sessions"));
    expect(cleanup?.values[0]).toEqual(digest(previous));
  });
});
