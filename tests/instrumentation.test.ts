import { afterEach, describe, expect, it, vi } from "vitest";

const maintenance = vi.hoisted(() => ({ runImageMaintenance: vi.fn(() => Promise.resolve()) }));
vi.mock("@/lib/admin/image-cleanup", () => maintenance);

const { onRequestError, register } = await import("@/instrumentation");

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  maintenance.runImageMaintenance.mockClear();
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

describe("register", () => {
  it("starts image upkeep in the background when the Node.js server starts with a database", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("DATABASE_URL", "postgresql://kb@127.0.0.1/kb");
    vi.stubEnv("NEXT_PHASE", "phase-production-server");
    await register();
    expect(maintenance.runImageMaintenance).toHaveBeenCalledWith({ startup: true });
  });

  it("still lets the server start when image upkeep can't load, such as when sharp can't", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("DATABASE_URL", "postgresql://kb@127.0.0.1/kb");
    vi.stubEnv("NEXT_PHASE", "phase-production-server");
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.resetModules();
    vi.doMock("@/lib/admin/image-cleanup", () => {
      throw new Error('Could not load the "sharp" module using the linux-x64 runtime');
    });
    try {
      const fresh = await import("@/instrumentation");
      await expect(fresh.register()).resolves.toBeUndefined();
    } finally {
      vi.doUnmock("@/lib/admin/image-cleanup");
      vi.resetModules();
    }
    expect(logged).toHaveBeenCalledTimes(1);
    expect(JSON.parse(logged.mock.calls[0][0] as string)).toMatchObject({ level: "error", message: "Image upkeep couldn't start." });
  });

  it("does nothing in the Edge runtime, during the build, or without a database", async () => {
    for (const [runtime, phase, url] of [
      ["edge", "phase-production-server", "postgresql://kb@127.0.0.1/kb"],
      ["nodejs", "phase-production-build", "postgresql://kb@127.0.0.1/kb"],
      ["nodejs", "phase-production-server", ""],
    ]) {
      vi.stubEnv("NEXT_RUNTIME", runtime);
      vi.stubEnv("NEXT_PHASE", phase);
      vi.stubEnv("DATABASE_URL", url);
      await register();
    }
    expect(maintenance.runImageMaintenance).not.toHaveBeenCalled();
  });
});
