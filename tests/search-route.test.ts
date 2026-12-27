import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resetThrottledLogs } from "@/lib/throttled-log";

const mocks = vi.hoisted(() => ({ searchArticles: vi.fn(), getSearchSuggestions: vi.fn() }));
vi.mock("@/lib/data/search", () => ({
  normalizeSearchQuery: (value: string) => value.trim(),
  searchArticles: mocks.searchArticles,
  getSearchSuggestions: mocks.getSearchSuggestions,
}));

const { GET } = await import("@/app/api/search/route");

afterEach(() => {
  vi.restoreAllMocks();
  resetThrottledLogs();
});

describe("search API", () => {
  it("logs a failed search as one JSON line, once a minute at most, without the query or the stack", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.searchArticles.mockRejectedValue(Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }));

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const response = await GET(new NextRequest("https://kb.newhaven.edu/api/search?q=jane.doe%40newhaven.edu"));
      expect(response.status).toBe(503);
    }

    expect(error).toHaveBeenCalledTimes(1);
    const line = String(error.mock.calls[0][0]);
    expect(JSON.parse(line)).toMatchObject({
      level: "error",
      message: "Search request failed.",
      error: { name: "Error", message: "connect ECONNREFUSED", code: "ECONNREFUSED" },
    });
    expect(line).not.toMatch(/jane\.doe|newhaven\.edu| {4}at /);
  });
});
