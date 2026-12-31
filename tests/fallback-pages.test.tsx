import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import AdminError from "@/app/admin/error";
import ErrorPage from "@/app/error";
import { metadata as notFoundMetadata } from "@/app/not-found";
import NoResults from "@/app/search/no-results";
import { IT_SUPPORT_URL, KACE_PORTAL_URL } from "@/lib/site-links";
import { axeViolations } from "./axe";

// The suggestions load from the database at request time; tests/not-found-suggestions.test.tsx covers them.
vi.mock("@/app/not-found-suggestions", () => ({ default: () => null }));

afterEach(() => {
  vi.restoreAllMocks();
});

function helpPanel() {
  return screen.getByRole("region", { name: "Contact the Help Desk" });
}

describe("a search with no results", () => {
  it("offers search tips, ways to browse and the Help Desk, without a copy button", () => {
    render(<NoResults />);
    expect(screen.getByText(/Check the spelling, try fewer or more general words/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Browse topics" }).getAttribute("href")).toBe("/topics");
    expect(screen.getByRole("link", { name: "See all guides" }).getAttribute("href")).toBe("/articles");
    expect(within(helpPanel()).getByRole("link", { name: "Submit a ticket" })).toHaveProperty("href", KACE_PORTAL_URL);
    expect(screen.queryByRole("button", { name: "Copy link to this page" })).toBeNull();
    expect(helpPanel().textContent).not.toMatch(/Copy the link/);
  });

  it("has no axe violations", async () => {
    const { container } = render(<main><h1>Search</h1><h2>No guides match “zzz”</h2><NoResults /></main>);
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("the error page", () => {
  it("links to the Help Desk without needing the database, and has no copy button", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<ErrorPage error={Object.assign(new Error("Database down"), { digest: "abc123" })} retry={() => {}} />);
    expect(screen.getByText("Reference: abc123")).toBeTruthy();
    expect(within(helpPanel()).getByRole("link", { name: "Submit a ticket" })).toHaveProperty("href", KACE_PORTAL_URL);
    expect(within(helpPanel()).getByRole("link", { name: "All IT support contacts" })).toHaveProperty("href", IT_SUPPORT_URL);
    expect(screen.queryByRole("button", { name: "Copy link to this page" })).toBeNull();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("gives the tab its own title instead of keeping the failed page's", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    document.title = "Printing | University of New Haven Knowledge Base";
    render(<ErrorPage error={new Error("Database down")} retry={() => {}} />);
    expect(document.title).toBe("Something went wrong | University of New Haven Knowledge Base");
  });

  it("gives a failed admin page the same tab title", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    document.title = "Version history";
    render(<AdminError error={new Error("Database down")} retry={() => {}} />);
    expect(document.title).toBe("Something went wrong | University of New Haven Knowledge Base");
  });

  it("has no axe violations", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { container } = render(<ErrorPage error={new Error("Database down")} retry={() => {}} />);
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("the 404 page", () => {
  it("has its own tab title, not the home page's", () => {
    // The root layout's title template turns this into "Page not found | University of New Haven Knowledge Base".
    expect(notFoundMetadata).toEqual({ title: "Page not found" });
  });
});
