// The admin session lookup and the sessions a sign-in ends, run against PostgreSQL: the real
// getAdminSession and saveAdminSignIn, with only the request's cookies stubbed.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as oidc from "openid-client";
import { finishAdminSignIn, getAdminSession, saveAdminSignIn, sealTransaction } from "@/lib/admin/auth";
import { queryRows } from "@/lib/postgres";

const cookieJar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name) } : undefined) }),
}));

vi.mock("next/server", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/server")>(),
  connection: vi.fn(async () => undefined),
}));
vi.mock("openid-client", async (importOriginal) => ({
  ...await importOriginal<typeof import("openid-client")>(),
  discovery: vi.fn(async () => ({})),
  enableNonRepudiationChecks: vi.fn(),
  authorizationCodeGrant: vi.fn(),
}));

const tenantId = randomUUID();
const clientId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

function configure(tenant = tenantId) {
  vi.stubEnv("ENTRA_TENANT_ID", tenant);
  vi.stubEnv("ENTRA_CLIENT_ID", clientId);
  vi.stubEnv("ENTRA_CLIENT_SECRET", "test-secret");
  vi.stubEnv("ADMIN_ORIGIN", "https://kb.newhaven.edu");
}

const digest = (token: string) => createHash("sha256").update(token).digest();

/** Signs an account in as saveAdminSignIn does after Microsoft sign-in, and returns the cookie's token. */
async function signIn(objectId: string, role: "admin" | "editor" | "student_worker", previousToken: string | null = null) {
  const token = randomBytes(32).toString("base64url");
  await saveAdminSignIn({
    tenantId,
    objectId,
    displayName: "Pat Example",
    email: "pat.example@newhaven.edu",
    role,
    tokenHash: digest(token),
    previousTokenHash: previousToken ? digest(previousToken) : null,
    expiresAt: new Date(Date.now() + 3_600_000),
  });
  return token;
}

function useCookie(token: string) {
  cookieJar.set("__Host-kb-admin-session", token);
}

async function sessionCount(token: string) {
  const [{ count }] = await queryRows<{ count: number }>(
    "SELECT count(*)::int AS count FROM admin_sessions WHERE token_hash = $1",
    [digest(token)],
  );
  return count;
}

beforeEach(() => {
  configure();
  cookieJar.clear();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("getAdminSession", () => {
  it("finds the session for the browser's cookie", async () => {
    const objectId = randomUUID();
    useCookie(await signIn(objectId, "editor"));
    const [{ id }] = await queryRows<{ id: string }>(
      "SELECT id::text FROM admin_accounts WHERE tenant_id = $1 AND object_id = $2", [tenantId, objectId],
    );
    await expect(getAdminSession()).resolves.toEqual({
      id, displayName: "Pat Example", email: "pat.example@newhaven.edu", role: "editor",
    });
  });

  it("finds nothing without a cookie, with a malformed one, or with one it never issued", async () => {
    await signIn(randomUUID(), "editor");
    await expect(getAdminSession()).resolves.toBeNull();
    useCookie("not a token");
    await expect(getAdminSession()).resolves.toBeNull();
    useCookie(randomBytes(32).toString("base64url"));
    await expect(getAdminSession()).resolves.toBeNull();
  });

  it("ignores the cookie name used without HTTPS when the site uses HTTPS", async () => {
    cookieJar.set("kb-admin-session", await signIn(randomUUID(), "editor"));
    await expect(getAdminSession()).resolves.toBeNull();
  });

  it("refuses an expired session", async () => {
    const token = await signIn(randomUUID(), "editor");
    useCookie(token);
    await queryRows("UPDATE admin_sessions SET expires_at = NOW() - interval '1 second' WHERE token_hash = $1", [digest(token)]);
    await expect(getAdminSession()).resolves.toBeNull();
  });

  it("refuses a session granted under a role the account no longer has", async () => {
    const objectId = randomUUID();
    useCookie(await signIn(objectId, "admin"));
    await queryRows("UPDATE admin_accounts SET role = 'editor' WHERE tenant_id = $1 AND object_id = $2", [tenantId, objectId]);
    await expect(getAdminSession()).resolves.toBeNull();
  });

  it("refuses a session from another tenant", async () => {
    useCookie(await signIn(randomUUID(), "admin"));
    configure(randomUUID());
    await expect(getAdminSession()).resolves.toBeNull();
  });
});

describe("saveAdminSignIn", () => {
  it("ends the account's sessions granted under another role, and keeps those under its current role", async () => {
    const objectId = randomUUID();
    const asAdmin = await signIn(objectId, "admin");
    const asEditor = await signIn(objectId, "editor");
    const againAsEditor = await signIn(objectId, "editor");
    expect(await sessionCount(asAdmin)).toBe(0);
    expect(await sessionCount(asEditor)).toBe(1);
    expect(await sessionCount(againAsEditor)).toBe(1);
  });

  it("ends the browser's previous session, even another account's", async () => {
    const first = await signIn(randomUUID(), "admin");
    const second = await signIn(randomUUID(), "editor", first);
    expect(await sessionCount(first)).toBe(0);
    useCookie(second);
    await expect(getAdminSession()).resolves.toMatchObject({ role: "editor" });
  });

  it("ends every account's expired sessions", async () => {
    const other = await signIn(randomUUID(), "editor");
    await queryRows("UPDATE admin_sessions SET expires_at = NOW() - interval '1 second' WHERE token_hash = $1", [digest(other)]);
    await signIn(randomUUID(), "editor");
    expect(await sessionCount(other)).toBe(0);
  });
});

describe("a sign-in by an account with no app role", () => {
  /** Finishes a Microsoft sign-in whose ID token has no KB.* role, in a browser with the given session cookie. */
  async function deniedSignIn(objectId: string, browserToken: string) {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.mocked(oidc.authorizationCodeGrant).mockResolvedValue({
      claims: () => ({
        iss: `https://login.microsoftonline.com/${tenantId}/v2.0`,
        aud: clientId,
        tid: tenantId,
        oid: objectId,
        exp: Math.floor(Date.now() / 1000) + 3600,
        roles: [],
      }),
    } as never);
    const state = randomBytes(32).toString("base64url");
    const signInCookie = sealTransaction(
      {
        tenantId, clientId, clientSecret: "test-secret", issuer: new URL(`https://login.microsoftonline.com/${tenantId}/v2.0`),
        origin: "https://kb.newhaven.edu", callbackUrl: "https://kb.newhaven.edu/api/admin/auth/callback", secure: true,
      },
      { state, nonce: "nonce", codeVerifier: "verifier", expiresAt: Date.now() + 600_000 },
    );
    return finishAdminSignIn(new NextRequest(`https://kb.newhaven.edu/api/admin/auth/callback?code=c&state=${state}`, {
      headers: { cookie: `__Host-kb-admin-sign-in=${signInCookie}; __Host-kb-admin-session=${browserToken}` },
    }));
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("ends that account's sessions and the browser's previous session, and leaves other sessions alone", async () => {
    const deniedId = randomUUID();
    const deniedElsewhere = await signIn(deniedId, "editor");
    const previous = await signIn(randomUUID(), "admin");
    const unrelated = await signIn(randomUUID(), "admin");

    const response = await deniedSignIn(deniedId, previous);
    expect(response.headers.get("location")).toBe("/admin?error=access-denied");
    expect(await sessionCount(deniedElsewhere)).toBe(0);
    expect(await sessionCount(previous)).toBe(0);
    expect(await sessionCount(unrelated)).toBe(1);
  });
});
