import type { ComponentProps } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ResultsHeading, SearchResultsLink } from "@/app/search/search-focus";

vi.mock("@/app/search/actions", () => ({ submitSearch: vi.fn() }));
// next/link needs the app router to navigate, which jsdom hasn't got. This stand-in calls
// onNavigate for a plain click only, as next/link does for a navigation in the same tab.
vi.mock("next/link", () => ({
  default: ({ onNavigate, ...props }: ComponentProps<"a"> & { onNavigate?: (event: { preventDefault(): void }) => void }) => (
    <a
      {...props}
      onClick={(event) => {
        event.preventDefault();
        if (!event.ctrlKey && !event.metaKey && !event.shiftKey) onNavigate?.({ preventDefault() {} });
      }}
    />
  ),
}));

describe("SearchResultsLink", () => {
  it("moves focus to the next result count, as a submitted search does, so it isn't left on the page", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<SearchResultsLink href="/search?q=student&audience=all">Search all audiences</SearchResultsLink>);
    const link = screen.getByRole("link", { name: "Search all audiences" });
    expect(link.getAttribute("href")).toBe("/search?q=student&audience=all");
    link.focus();
    await user.keyboard("{Enter}");

    // The new page: the link is gone and the new count renders.
    rerender(<ResultsHeading key="all:student">3 articles match “student”</ResultsHeading>);
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2 }));
  });

  it("leaves focus alone after a click that opens a new tab", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<SearchResultsLink href="/search?q=student&audience=all">Search all audiences</SearchResultsLink>);
    await user.keyboard("{Control>}");
    await user.click(screen.getByRole("link", { name: "Search all audiences" }));
    await user.keyboard("{/Control}");

    rerender(<ResultsHeading key="all:student">3 articles match “student”</ResultsHeading>);
    expect(document.activeElement).not.toBe(screen.getByRole("heading", { level: 2 }));
  });
});
