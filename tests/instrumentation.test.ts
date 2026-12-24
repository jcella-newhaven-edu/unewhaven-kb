import { afterEach, describe, expect, it, vi } from "vitest";
import { onRequestError } from "@/instrumentation";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const request = {
  path: "/search?q=jane+doe",
  method: "POST",
  headers: { cookie: "__Host-kb-admin-session=secret-cookie", authorization: "Bearer secret-token", "next-action": "abc" },
};
const context = {
  routerKind: "App Router",
  routePath: "/search",
  routeType: "action",
  renderSource: "react-server-components",
  revalidateReason: undefined,
} as const;

async function capture(error: unknown) {
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  await onRequestError(error, request, context);
  expect(logged).toHaveBeenCalledTimes(1);
  const line = logged.mock.calls[0][0] as string;
  return { line, entry: JSON.parse(line) as Record<string, unknown> };
}

describe("onRequestError", () => {
  it("logs one JSON line with the digest, request and route", async () => {
    vi.stubEnv("KB_VERSION", "0.2.1");
    vi.stubEnv("KB_BUILD_NUMBER", "64");
    const error = Object.assign(new Error("relation \"articles\" does not exist"), { digest: "2914418237" });
    const { entry } = await capture(error);
    expect(entry).toEqual({
      time: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      level: "error",
      message: "Request failed.",
      version: "0.2.1",
      build: 64,
      digest: "2914418237",
      method: "POST",
      path: "/search",
      routePath: "/search",
      routeType: "action",
      renderSource: "react-server-components",
      error: { name: "Error", message: "relation \"articles\" does not exist", digest: "2914418237" },
    });
  });

  it("never logs the query string, headers, cookies or tokens", async () => {
    const { line } = await capture(new Error("Failed."));
    expect(line).not.toContain("jane");
    expect(line).not.toContain("secret-cookie");
    expect(line).not.toContain("secret-token");
    expect(line).not.toContain("next-action");
  });

  it("logs a thrown value that is not an Error by its type only", async () => {
    const { entry } = await capture("a string with person@newhaven.edu");
    expect(entry.error).toEqual({ name: "string" });
    expect(entry).not.toHaveProperty("digest");
  });
});
