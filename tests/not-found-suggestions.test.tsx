import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NotFoundSuggestions from "@/app/not-found-suggestions";
import { getSearchSuggestions } from "@/lib/data/search";
import { resetThrottledLogs } from "@/lib/throttled-log";
import { axeViolations } from "./axe";

vi.mock("@/lib/data/search", () => ({ getSearchSuggestions: vi.fn() }));
vi.mock("next/server", () => ({ connection: vi.fn(async () => undefined) }));

const recent = [
  { slug: "reset-a-forgotten-password", title: "Reset a forgotten password", summary: "Choose a new password.", topicSlug: "passwords", topicTitle: "Passwords", topicIcon: "key", audience: "everyone" as const },
  { slug: "my-account-is-locked", title: "My account is locked", summary: "", topicSlug: "accounts", topicTitle: "Accounts", topicIcon: "users", audience: "students" as const },
];

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  vi.mocked(getSearchSuggestions).mockReset();
});

describe("NotFoundSuggestions", () => {
  it("lists the four most recently updated articles under their own heading", async () => {
    vi.mocked(getSearchSuggestions).mockResolvedValue(recent);
    render(await NotFoundSuggestions({}));
    expect(getSearchSuggestions).toHaveBeenCalledWith(4);
    const section = screen.getByRole("region", { name: "Recently updated articles" });
    expect(within(section).getAllByRole("heading", { level: 3 }).map((h) => h.textContent?.replace(/\s+/g, " "))).toEqual([
      "Reset a forgotten password",
      "My account is locked, For students",
    ]);
    // In the search results' style: each guide's topic shows with it.
    expect(within(section).getByText("Passwords")).toBeTruthy();
    expect(within(section).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/articles/reset-a-forgotten-password",
      "/articles/my-account-is-locked",
    ]);
  });

  it("takes the spacing the page gives it", async () => {
    vi.mocked(getSearchSuggestions).mockResolvedValue(recent);
    render(await NotFoundSuggestions({ className: "mt-10" }));
    expect(screen.getByRole("region", { name: "Recently updated articles" }).className).toBe("mt-10");
  });

  it("shows nothing, instead of an error page, when the database can't be reached", async () => {
    resetThrottledLogs();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(getSearchSuggestions).mockRejectedValue(new Error("connect ECONNREFUSED"));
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
    vi.mocked(getSearchSuggestions).mockResolvedValue(recent);
    const { container } = render(<main><h1>Not found</h1>{await NotFoundSuggestions({})}</main>);
    expect(await axeViolations(container)).toEqual([]);
  });
});
