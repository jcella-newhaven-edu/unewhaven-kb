import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resetThrottledLogs } from "@/lib/throttled-log";

const mocks = vi.hoisted(() => ({ searchGuides: vi.fn(), getSearchSuggestions: vi.fn() }));
vi.mock("@/lib/data/search", () => ({
  normalizeSearchQuery: (value: string) => value.trim(),
  searchGuides: mocks.searchGuides,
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
    mocks.searchGuides.mockRejectedValue(Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }));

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

  it("returns the results with the audience picked from the search's words, and none for suggestions", async () => {
    const result = { slug: "borrow", title: "Borrow a laptop", summary: "", topicSlug: "it", topicTitle: "IT", audience: "students" };
    mocks.searchGuides.mockResolvedValue({ results: [result], inferredAudience: "students", taggedLeftOut: false, otherLeftOut: true, extra: 1 });
    const response = await GET(new NextRequest("https://kb.newhaven.edu/api/search?q=student"));
    expect(mocks.searchGuides).toHaveBeenCalledWith("student");
    // What was left out goes with it, for the dialog's note; nothing else does.
    expect(await response.json()).toEqual({ results: [result], inferredAudience: "students", taggedLeftOut: false, otherLeftOut: true });

    mocks.getSearchSuggestions.mockResolvedValue([result]);
    expect(await (await GET(new NextRequest("https://kb.newhaven.edu/api/search?q="))).json())
      .toEqual({ results: [result], inferredAudience: null, taggedLeftOut: false, otherLeftOut: false });
  });
});
