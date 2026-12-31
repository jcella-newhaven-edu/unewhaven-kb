import { randomBytes } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as oidc from "openid-client";
import {
  isAdminAuthConfigured,
  isAdminOrigin,
  openTransaction,
  sealTransaction,
  signInErrorFields,
  signOutAdmin,
} from "@/lib/admin/auth";
import { formatLogLine } from "@/lib/log";
import { resetThrottledLogs } from "@/lib/throttled-log";
import { queryRows } from "@/lib/postgres";

vi.mock("@/lib/postgres", () => ({ queryRows: vi.fn(), withTransaction: vi.fn() }));

type Settings = Parameters<typeof sealTransaction>[0];
type Transaction = Parameters<typeof sealTransaction>[1];

const tenantId = "0b5f2a7c-1d2e-4f30-9a8b-112233445566";
const clientId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

const settings: Settings = {
  tenantId,
  clientId,
  clientSecret: "test-secret",
  issuer: new URL(`https://login.microsoftonline.com/${tenantId}/v2.0`),
  origin: "https://kb.newhaven.edu",
  callbackUrl: "https://kb.newhaven.edu/api/admin/auth/callback",
  secure: true,
};

function transaction(fields: Partial<Transaction> = {}): Transaction {
  return {
    state: randomBytes(32).toString("base64url"),
    nonce: randomBytes(32).toString("base64url"),
    codeVerifier: randomBytes(32).toString("base64url"),
    expiresAt: Date.now() + 10 * 60 * 1000,
    ...fields,
  };
}

describe("sign-in transaction cookie", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("opens what it sealed", () => {
    const value = transaction();
    const sealed = sealTransaction(settings, value);
    expect(sealed).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(sealed.length).toBeLessThanOrEqual(1024);
    expect(openTransaction(settings, sealed)).toEqual(value);
  });

  it("uses a new IV each time", () => {
    const value = transaction();
    const first = sealTransaction(settings, value);
    const second = sealTransaction(settings, value);
    expect(first).not.toBe(second);
    expect(openTransaction(settings, second)).toEqual(value);
  });

  it("does not reveal the transaction", () => {
    const value = transaction();
    const decoded = Buffer.from(sealTransaction(settings, value), "base64url").toString("latin1");
    expect(decoded).not.toContain(value.state);
    expect(decoded).not.toContain(value.codeVerifier);
  });

  it("rejects a transaction at its expiresAt time", () => {
    vi.useFakeTimers({ now: new Date("2026-12-22T12:00:00Z") });
    const sealed = sealTransaction(settings, transaction());
    vi.advanceTimersByTime(10 * 60 * 1000 - 1);
    expect(openTransaction(settings, sealed)).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(openTransaction(settings, sealed)).toBeNull();
  });

  it("rejects a changed cookie", () => {
    const sealed = Buffer.from(sealTransaction(settings, transaction()), "base64url");
    for (const index of [0, 12, 28, sealed.length - 1]) {
      const tampered = Buffer.from(sealed);
      tampered[index] ^= 1;
      expect(openTransaction(settings, tampered.toString("base64url")), `byte ${index}`).toBeNull();
    }
    expect(openTransaction(settings, sealed.subarray(0, -1).toString("base64url"))).toBeNull();
  });

  it("rejects a cookie sealed with other app credentials", () => {
    const sealed = sealTransaction(settings, transaction());
    expect(openTransaction({ ...settings, clientSecret: "other-secret" }, sealed)).toBeNull();
    expect(openTransaction({ ...settings, clientId: "ffffffff-bbbb-cccc-dddd-eeeeeeeeeeee" }, sealed)).toBeNull();
    // The tenant and origin are not part of the key.
    expect(openTransaction({ ...settings, origin: "https://other.example.edu" }, sealed)).not.toBeNull();
  });

  it("rejects malformed values", () => {
    for (const value of [undefined, "", "abc.def", "abc=", "a".repeat(1025), Buffer.alloc(28).toString("base64url")]) {
      expect(openTransaction(settings, value), String(value).slice(0, 20)).toBeNull();
    }
  });

  it("rejects values over 1,024 characters before opening them", () => {
    // 768 bytes make 1,024 characters. One more byte makes 1,026.
    const value = transaction({ nonce: "" });
    const padding = 768 - 28 - JSON.stringify(value).length;
    const largest = sealTransaction(settings, { ...value, nonce: "n".repeat(padding) });
    expect(largest).toHaveLength(1024);
    expect(openTransaction(settings, largest)).not.toBeNull();
    const tooLong = sealTransaction(settings, { ...value, nonce: "n".repeat(padding + 1) });
    expect(tooLong).toHaveLength(1026);
    expect(openTransaction(settings, tooLong)).toBeNull();
  });

  it("rejects sealed contents with the wrong shape", () => {
    expect(openTransaction(settings, sealTransaction(settings, transaction({ state: "short" })))).toBeNull();
    expect(openTransaction(settings, sealTransaction(settings, transaction({ nonce: 1 as unknown as string })))).toBeNull();
    expect(openTransaction(settings, sealTransaction(settings, transaction({ expiresAt: "9999999999999" as unknown as number })))).toBeNull();
  });
});

describe("admin sign-in settings", () => {
  function configure(fields: Partial<Record<"tenant" | "client" | "secret" | "origin", string>> = {}) {
    vi.stubEnv("ENTRA_TENANT_ID", fields.tenant ?? tenantId);
    vi.stubEnv("ENTRA_CLIENT_ID", fields.client ?? clientId);
    vi.stubEnv("ENTRA_CLIENT_SECRET", fields.secret ?? "test-secret");
    vi.stubEnv("ADMIN_ORIGIN", fields.origin ?? "https://kb.newhaven.edu");
  }

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("needs every setting", () => {
    configure();
    expect(isAdminAuthConfigured()).toBe(true);
    for (const field of ["tenant", "client", "secret", "origin"] as const) {
      configure({ [field]: "" });
      expect(isAdminAuthConfigured(), field).toBe(false);
    }
    configure({ secret: "   " });
    expect(isAdminAuthConfigured()).toBe(false);
  });

  it("needs GUIDs for the tenant and client IDs", () => {
    configure({ tenant: "contoso.onmicrosoft.com" });
    expect(isAdminAuthConfigured()).toBe(false);
    configure({ client: "not-a-guid" });
    expect(isAdminAuthConfigured()).toBe(false);
    configure({ tenant: ` ${tenantId.toUpperCase()} ` });
    expect(isAdminAuthConfigured()).toBe(true);
  });

  it("needs a bare HTTPS origin, or HTTP on a loopback address", () => {
    for (const origin of ["https://kb.newhaven.edu", "https://kb.newhaven.edu/", "http://localhost:3000", "http://127.0.0.1:3000", "http://[::1]:3000"]) {
      configure({ origin });
      expect(isAdminAuthConfigured(), origin).toBe(true);
    }
    for (const origin of [
      "http://kb.newhaven.edu",
      "https://kb.newhaven.edu/kb",
      "https://kb.newhaven.edu/?a=1",
      "https://kb.newhaven.edu/#a",
      "https://user:pass@kb.newhaven.edu",
      "ftp://kb.newhaven.edu",
      "kb.newhaven.edu",
    ]) {
      configure({ origin });
      expect(isAdminAuthConfigured(), origin).toBe(false);
    }
  });

  it("logs which setting turned sign-in off, never its value", () => {
    resetThrottledLogs();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const logged = () => error.mock.calls.map(([line]) => JSON.parse(String(line)) as { level: string; message: string });
    const cases: [Parameters<typeof configure>[0], string][] = [
      [{ secret: "" }, "Admin sign-in is off: ENTRA_CLIENT_SECRET is not set."],
      [{ tenant: "", origin: "" }, "Admin sign-in is off: ENTRA_TENANT_ID, ADMIN_ORIGIN are not set."],
      [{ tenant: "contoso.onmicrosoft.com" }, "Admin sign-in is off: ENTRA_TENANT_ID is not a GUID."],
      [{ client: "not-a-guid" }, "Admin sign-in is off: ENTRA_CLIENT_ID is not a GUID."],
      [{ origin: "kb.newhaven.edu" }, "Admin sign-in is off: ADMIN_ORIGIN is not a URL."],
      [{ origin: "https://user:hunter2@kb.newhaven.edu/kb" }, "Admin sign-in is off: ADMIN_ORIGIN must be an origin only, with no path, query, fragment or user name."],
      [{ origin: "http://kb.newhaven.edu" }, "Admin sign-in is off: ADMIN_ORIGIN must use https, or http on a loopback address."],
    ];
    try {
      for (const [fields, message] of cases) {
        error.mockClear();
        configure({ secret: "very-secret-value", ...fields });
        expect(isAdminAuthConfigured()).toBe(false);
        expect(logged(), message).toEqual([expect.objectContaining({ level: "error", message })]);
        expect(String(error.mock.calls[0][0])).not.toMatch(/very-secret-value|hunter2|contoso|not-a-guid/);
      }

      // Once a minute at most, however many requests check the settings.
      error.mockClear();
      expect(isAdminAuthConfigured()).toBe(false);
      expect(error).not.toHaveBeenCalled();

      // A site with none of the settings, such as local development, has nothing to report.
      configure({ tenant: "", client: "", secret: "", origin: "" });
      expect(isAdminAuthConfigured()).toBe(false);
      configure();
      expect(isAdminAuthConfigured()).toBe(true);
      expect(error).not.toHaveBeenCalled();
    } finally {
      error.mockRestore();
      resetThrottledLogs();
    }
  });

  it("matches the Origin header against the configured origin", () => {
    configure({ origin: "https://KB.newhaven.edu/" });
    const request = (origin?: string) =>
      new Request("https://kb.newhaven.edu/api/admin/auth/logout", { method: "POST", headers: origin ? { origin } : {} });
    expect(isAdminOrigin(request("https://kb.newhaven.edu"))).toBe(true);
    expect(isAdminOrigin(request("https://kb.newhaven.edu.evil.example"))).toBe(false);
    expect(isAdminOrigin(request("http://kb.newhaven.edu"))).toBe(false);
    expect(isAdminOrigin(request("null"))).toBe(false);
    expect(isAdminOrigin(request())).toBe(false);

    configure({ origin: "" });
    expect(isAdminOrigin(request("https://kb.newhaven.edu"))).toBe(false);
  });
});

describe("sign-out", () => {
  const token = randomBytes(32).toString("base64url");

  function signOutRequest() {
    return new NextRequest("https://kb.newhaven.edu/api/admin/auth/logout", {
      method: "POST",
      headers: { origin: "https://kb.newhaven.edu", cookie: `__Host-kb-admin-session=${token}` },
    });
  }

  function expectSignedOut(response: Response) {
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/admin");
    const cookie = response.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/^__Host-kb-admin-session=;/);
    expect(cookie).toMatch(/Max-Age=0/i);
  }

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.mocked(queryRows).mockReset();
    vi.restoreAllMocks();
  });

  function configure() {
    vi.stubEnv("ENTRA_TENANT_ID", tenantId);
    vi.stubEnv("ENTRA_CLIENT_ID", clientId);
    vi.stubEnv("ENTRA_CLIENT_SECRET", "test-secret");
    vi.stubEnv("ADMIN_ORIGIN", "https://kb.newhaven.edu");
  }

  it("deletes the session and clears the cookie", async () => {
    configure();
    vi.mocked(queryRows).mockResolvedValue([]);
    expectSignedOut(await signOutAdmin(signOutRequest()));
    expect(queryRows).toHaveBeenCalledWith("DELETE FROM admin_sessions WHERE token_hash = $1", [expect.any(Buffer)]);
  });

  it.each([
    ["no Origin header", undefined],
    ["another site's Origin", "https://evil.example"],
    ["a look-alike Origin", "https://kb.newhaven.edu.evil.example"],
    ["the Origin over plain HTTP", "http://kb.newhaven.edu"],
  ])("refuses a sign-out with %s and keeps the session", async (_, origin) => {
    configure();
    const request = new NextRequest("https://kb.newhaven.edu/api/admin/auth/logout", {
      method: "POST",
      headers: { ...(origin ? { origin } : {}), cookie: `__Host-kb-admin-session=${token}` },
    });
    const response = await signOutAdmin(request);
    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(queryRows).not.toHaveBeenCalled();
  });

  it("still clears the cookie when the database is unavailable", async () => {
    configure();
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(queryRows).mockRejectedValue(new Error("connect ECONNREFUSED"));
    expectSignedOut(await signOutAdmin(signOutRequest()));
    expect(JSON.parse(logged.mock.calls[0][0] as string)).toMatchObject({
      level: "error",
      message: "Admin session revocation failed.",
      error: { name: "Error", message: "connect ECONNREFUSED" },
    });
  });
});

describe("sign-in error logging", () => {
  const traceId = "11111111-2222-3333-4444-555555555555";
  const correlationId = "66666666-7777-8888-9999-000000000000";

  it("logs Entra's error and AADSTS description from the callback, but not the callback parameters", () => {
    const params = new URLSearchParams({
      error: "access_denied",
      error_description: "AADSTS65004: User declined to consent to access the app.",
      state: "secret-state",
    });
    const fields = signInErrorFields(new oidc.AuthorizationResponseError("authorization response from the server is an error", { cause: params }));
    expect(fields).toEqual({
      errorClass: "AuthorizationResponseError",
      errorCode: "OAUTH_AUTHORIZATION_RESPONSE_ERROR",
      oauthError: "access_denied",
      errorDescription: "AADSTS65004: User declined to consent to access the app.",
    });
    expect(JSON.stringify(fields)).not.toContain("secret-state");
  });

  it("logs the token endpoint's error codes and IDs, but not the rest of its response", () => {
    const body = {
      error: "invalid_client",
      error_description: `AADSTS7000222: The provided client secret keys for app '${clientId}' are expired. Trace ID: ${traceId}`,
      error_codes: [7000222],
      trace_id: traceId,
      correlation_id: correlationId,
      error_uri: "https://login.microsoftonline.com/error?code=7000222",
      timestamp: "2026-12-24 15:00:00Z",
    };
    const response = new Response(JSON.stringify(body), { status: 401 });
    const fields = signInErrorFields(new oidc.ResponseBodyError("server responded with an error in the response body", { cause: body, response }));
    expect(fields).toEqual({
      errorClass: "ResponseBodyError",
      errorCode: "OAUTH_RESPONSE_BODY_ERROR",
      oauthError: "invalid_client",
      errorDescription: body.error_description,
      status: 401,
      entraErrorCodes: [7000222],
      traceId,
      correlationId,
    });
  });

  it("logs the message and cause of other failures, such as discovery", () => {
    const cause = Object.assign(new Error("getaddrinfo ENOTFOUND login.microsoftonline.com"), { code: "ENOTFOUND" });
    const fields = signInErrorFields(new TypeError("fetch failed", { cause }));
    expect(fields).toEqual({ errorClass: "TypeError", errorMessage: "fetch failed", cause });
  });

  it("masks an email address that Entra puts in the description", () => {
    const params = new URLSearchParams({
      error: "invalid_request",
      error_description: "AADSTS50020: User account 'first.last@newhaven.edu' from identity provider 'live.com' does not exist in tenant.",
    });
    const line = formatLogLine("warn", "Could not finish admin sign-in.", signInErrorFields(new oidc.AuthorizationResponseError("x", { cause: params })));
    expect(line).not.toContain("first.last");
    expect(JSON.parse(line).errorDescription).toBe("AADSTS50020: User account '[email]' from identity provider 'live.com' does not exist in tenant.");
  });

  it("describes a thrown value that is not an Error by its type", () => {
    expect(signInErrorFields("nope")).toEqual({ errorClass: "string" });
  });
});
