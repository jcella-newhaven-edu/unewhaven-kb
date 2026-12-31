import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ queryRows: vi.fn() }));

vi.mock("@/lib/postgres", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/postgres")>(),
  queryRows: mocks.queryRows,
}));
vi.mock("next/server", () => ({ connection: vi.fn(async () => undefined) }));

const { GET } = await import("@/app/api/health/route");
const { resetThrottledLogs } = await import("@/lib/throttled-log");

beforeEach(() => {
  resetThrottledLogs();
  mocks.queryRows.mockReset();
  vi.stubEnv("KB_VERSION", "0.2.1");
  vi.stubEnv("KB_BUILD_NUMBER", "64");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("GET /api/health", () => {
  it("returns 200 and only the status when PostgreSQL answers", async () => {
    mocks.queryRows.mockResolvedValue([{ "?column?": 1 }]);
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ status: "ok" });
    expect(mocks.queryRows).toHaveBeenCalledWith("SELECT 1");
  });

  it("returns 503 without details when PostgreSQL is unreachable", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.queryRows.mockRejectedValue(new Error("connect ECONNREFUSED 10.0.0.5:5432"));
    const response = await GET();
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.text();
    expect(JSON.parse(body)).toEqual({ status: "unavailable" });
    expect(body).not.toContain("ECONNREFUSED");
    expect(JSON.parse(logged.mock.calls[0][0] as string)).toMatchObject({ level: "error", message: "Health check failed." });
  });

  it("logs a failure at most once a minute, however often it's called while PostgreSQL is down", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.queryRows.mockRejectedValue(new Error("connect ECONNREFUSED 10.0.0.5:5432"));
    for (let call = 0; call < 5; call += 1) expect((await GET()).status).toBe(503);
    expect(logged).toHaveBeenCalledOnce();
  });

  it("returns 503 after 2 seconds when PostgreSQL does not answer", async () => {
    vi.useFakeTimers();
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.queryRows.mockReturnValue(new Promise(() => undefined));
    const pending = GET();
    await vi.advanceTimersByTimeAsync(1999);
    let settled = false;
    void pending.then(() => { settled = true; });
    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const response = await pending;
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "unavailable" });
    expect(JSON.parse(logged.mock.calls[0][0] as string).error).toMatchObject({ message: "PostgreSQL did not answer within 2000 ms." });
  });

  it("never includes the version or build number", async () => {
    mocks.queryRows.mockResolvedValue([]);
    const body = await (await GET()).text();
    expect(body).not.toContain("0.2.1");
    expect(body).not.toContain("64");
  });
});
