import { afterEach, describe, expect, it, vi } from "vitest";
import { REDACTED, formatLogLine, log, scrubText, withoutQuery } from "@/lib/log";

const now = new Date("2026-12-24T15:00:00Z");

function parse(line: string) {
  return JSON.parse(line) as Record<string, unknown>;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("log lines", () => {
  it("writes one JSON object with the time, level, message, version and build number", () => {
    vi.stubEnv("KB_VERSION", "0.2.1");
    vi.stubEnv("KB_BUILD_NUMBER", "64");
    const line = formatLogLine("warn", "Something happened.", { count: 3, ok: false }, now);
    expect(line).not.toContain("\n");
    expect(parse(line)).toEqual({
      time: "2026-12-24T15:00:00.000Z",
      level: "warn",
      message: "Something happened.",
      version: "0.2.1",
      build: 64,
      count: 3,
      ok: false,
    });
  });

  it("uses null for an unknown version and build number", () => {
    vi.stubEnv("KB_VERSION", "");
    vi.stubEnv("KB_BUILD_NUMBER", "");
    expect(parse(formatLogLine("info", "Started.", {}, now))).toMatchObject({ version: null, build: null });
  });

  it("does not let fields replace the standard keys", () => {
    vi.stubEnv("KB_VERSION", "0.2.1");
    const line = parse(formatLogLine("info", "Real.", { level: "debug", message: "Fake.", version: "9.9.9", time: "x" }, now));
    expect(line).toMatchObject({ level: "info", message: "Real.", version: "0.2.1", time: "2026-12-24T15:00:00.000Z" });
  });

  it("writes errors to stderr, warnings to console.warn and the rest to stdout", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const info = vi.spyOn(console, "log").mockImplementation(() => undefined);
    log("error", "E");
    log("warn", "W");
    log("info", "I");
    expect(parse(error.mock.calls[0][0] as string)).toMatchObject({ level: "error", message: "E" });
    expect(parse(warn.mock.calls[0][0] as string)).toMatchObject({ level: "warn", message: "W" });
    expect(parse(info.mock.calls[0][0] as string)).toMatchObject({ level: "info", message: "I" });
  });

  it("still logs the message when a field cannot be serialized", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    log("error", "Failed.", { big: { toJSON: () => { throw new Error("no"); } } });
    expect(parse(error.mock.calls[0][0] as string)).toMatchObject({ message: "Failed." });
  });
});

describe("log redaction", () => {
  it("redacts fields named after secrets, personal data, queries and request data", () => {
    const fields = {
      token: "abc",
      accessToken: "abc",
      id_token: "abc",
      clientSecret: "abc",
      password: "abc",
      cookie: "abc",
      cookies: "abc",
      Authorization: "abc",
      session: "abc",
      sessionToken: "abc",
      email: "person@newhaven.edu",
      userEmail: "person@newhaven.edu",
      code: "abc",
      state: "abc",
      nonce: "abc",
      codeVerifier: "abc",
      q: "reset password",
      query: "reset password",
      searchTerm: "reset password",
      body: { title: "Draft" },
      requestBody: "{}",
      headers: { cookie: "abc" },
    };
    const line = parse(formatLogLine("info", "Fields.", fields, now));
    for (const key of Object.keys(fields)) expect(line[key], key).toBe(REDACTED);
  });

  it("keeps ordinary fields, including error codes", () => {
    const line = parse(formatLogLine("info", "Fields.", { errorCode: "OAUTH_RESPONSE_BODY_ERROR", status: 401, method: "POST", routeType: "action" }, now));
    expect(line).toMatchObject({ errorCode: "OAUTH_RESPONSE_BODY_ERROR", status: 401, method: "POST", routeType: "action" });
  });

  it("redacts nested fields too", () => {
    const line = parse(formatLogLine("info", "Nested.", { request: { path: "/a?b=c", user: { email: "x@y.edu", name: "kept" } } }, now));
    expect(line.request).toEqual({ path: "/a", user: { email: REDACTED, name: "kept" } });
  });

  it("drops the query string and fragment from paths and URLs", () => {
    expect(withoutQuery("/search?q=my+name#top")).toBe("/search");
    const line = parse(formatLogLine("info", "Paths.", { path: "/search?q=x", url: "https://kb.newhaven.edu/api/admin/auth/callback?code=abc&state=def", referrer: "/a#b" }, now));
    expect(line).toMatchObject({ path: "/search", url: "https://kb.newhaven.edu/api/admin/auth/callback", referrer: "/a" });
  });

  it("masks email addresses, tokens and sensitive URL parameters inside text", () => {
    const jwt = "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjMifQ.c2lnbmF0dXJl";
    expect(scrubText("AADSTS50020: User account 'first.last@newhaven.edu' from identity provider does not exist")).toBe(
      "AADSTS50020: User account '[email]' from identity provider does not exist",
    );
    expect(scrubText(`id token ${jwt} end`)).toBe("id token [token] end");
    expect(scrubText("Authorization: Bearer abc.def-123")).toBe("Authorization: Bearer [redacted]");
    expect(scrubText("GET /api/admin/auth/callback?code=0.AXYZ&state=abc&session_state=s1 failed")).toBe(
      "GET /api/admin/auth/callback?code=[redacted]&state=[redacted]&session_state=[redacted] failed",
    );
    expect(scrubText("/search?q=john+smith&page=2")).toBe("/search?q=[redacted]&page=2");
  });

  it("masks text in messages and string fields", () => {
    const line = parse(formatLogLine("warn", "Failed for a@b.edu", { detail: "user a@b.edu" }, now));
    expect(line).toMatchObject({ message: "Failed for [email]", detail: "user [email]" });
  });

  it("logs errors as their name, scrubbed message, code, digest and cause, without the stack", () => {
    const cause = Object.assign(new Error("connect ECONNREFUSED 10.0.0.5:5432"), { code: "ECONNREFUSED" });
    const error = Object.assign(new Error("Query failed for x@y.edu", { cause }), { digest: "123456" });
    const line = parse(formatLogLine("error", "Failed.", { error }, now));
    expect(line.error).toEqual({
      name: "Error",
      message: "Query failed for [email]",
      digest: "123456",
      cause: { name: "Error", message: "connect ECONNREFUSED 10.0.0.5:5432", code: "ECONNREFUSED" },
    });
    expect(JSON.stringify(line)).not.toContain("at ");
  });

  it("keeps a PostgreSQL error's SQLSTATE code and object names, but not its row details", () => {
    const error = Object.assign(new Error("duplicate key value violates unique constraint \"articles_pkey\""), {
      name: "DatabaseError",
      code: "23505",
      table: "articles",
      constraint: "articles_pkey",
      routine: "_bt_check_unique",
      detail: "Key (slug)=(secret-draft) already exists.",
      where: "SQL statement \"INSERT ...\"",
    });
    const logged = parse(formatLogLine("error", "Failed.", { error }, now)).error;
    expect(logged).toEqual({
      name: "DatabaseError",
      message: "duplicate key value violates unique constraint \"articles_pkey\"",
      code: "23505",
      table: "articles",
      constraint: "articles_pkey",
      routine: "_bt_check_unique",
    });
    expect(parse(formatLogLine("error", "Failed.", { error: Object.assign(new Error("x"), { code: "40P01" }) }, now)).error)
      .toMatchObject({ code: "40P01" });
  });

  it("does not log an error code that looks like an authorization code", () => {
    const error = Object.assign(new Error("Failed."), { code: "0.AXYZabc-def" });
    expect(parse(formatLogLine("error", "Failed.", { error }, now)).error).toEqual({ name: "Error", message: "Failed." });
  });

  it("leaves out URLSearchParams, Headers and other class instances", () => {
    const line = parse(formatLogLine("info", "Objects.", { params: new URLSearchParams("code=abc"), list: new Map([["a", 1]]) }, now));
    expect(line).toMatchObject({ params: "[URLSearchParams]", list: "[Map]" });
    expect(JSON.stringify(line)).not.toContain("abc");
  });

  it("caps long text, long arrays and deep nesting", () => {
    const line = parse(formatLogLine("info", "Big.", {
      text: "x".repeat(5000),
      items: Array.from({ length: 50 }, (_, index) => index),
      deep: { a: { b: { c: { d: { e: 1 } } } } },
    }, now));
    expect((line.text as string).length).toBe(1001);
    expect(line.items).toHaveLength(20);
    expect(line.deep).toEqual({ a: { b: { c: { d: "[nested]" } } } });
  });
});
