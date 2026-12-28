import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NotFoundSuggestions from "@/app/not-found-suggestions";
import { getRecentArticles } from "@/lib/data/articles";
import { resetThrottledLogs } from "@/lib/throttled-log";
import { axeViolations } from "./axe";

vi.mock("@/lib/data/articles", () => ({ getRecentArticles: vi.fn() }));
vi.mock("next/server", () => ({ connection: vi.fn(async () => undefined) }));

const recent = [
  { slug: "reset-a-forgotten-password", title: "Reset a forgotten password", summary: "Choose a new password.", topicSlug: "passwords", topicSlugs: ["passwords"], audience: "everyone" as const, updated: new Date("2026-12-19T00:00:00Z") },
  { slug: "my-account-is-locked", title: "My account is locked", summary: "", topicSlug: "accounts", topicSlugs: ["accounts"], audience: "everyone" as const, updated: new Date("2026-12-04T00:00:00Z") },
];

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  vi.mocked(getRecentArticles).mockReset();
});

describe("NotFoundSuggestions", () => {
  it("lists the four most recently updated articles under their own heading", async () => {
    vi.mocked(getRecentArticles).mockResolvedValue(recent);
    render(await NotFoundSuggestions({}));
    expect(getRecentArticles).toHaveBeenCalledWith(4);
    const section = screen.getByRole("region", { name: "Recently updated articles" });
    expect(within(section).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "Reset a forgotten password",
      "My account is locked",
    ]);
    expect(within(section).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/articles/reset-a-forgotten-password",
      "/articles/my-account-is-locked",
    ]);
  });

  it("takes the spacing the page gives it", async () => {
    vi.mocked(getRecentArticles).mockResolvedValue(recent);
    render(await NotFoundSuggestions({ className: "mt-10" }));
    expect(screen.getByRole("region", { name: "Recently updated articles" }).className).toBe("mt-10");
  });

  it("shows nothing, instead of an error page, when the database can't be reached", async () => {
    resetThrottledLogs();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(getRecentArticles).mockRejectedValue(new Error("connect ECONNREFUSED"));
    expect(await NotFoundSuggestions({})).toBeNull();
    // One JSON line through lib/log.ts: the error's name and message, without the stack.
    expect(error).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(error.mock.calls[0][0]))).toMatchObject({
      level: "error",
      message: "Could not load suggested articles.",
      error: { name: "Error", message: "connect ECONNREFUSED" },
    });
    expect(String(error.mock.calls[0][0])).not.toContain("    at ");
  });

  it("has no axe violations", async () => {
    vi.mocked(getRecentArticles).mockResolvedValue(recent);
    const { container } = render(<main><h1>Not found</h1>{await NotFoundSuggestions({})}</main>);
    expect(await axeViolations(container)).toEqual([]);
  });
});
