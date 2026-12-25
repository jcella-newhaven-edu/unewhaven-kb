import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import ArticleBreadcrumb from "@/components/ArticleBreadcrumb";
import { axeViolations } from "./axe";

const trail = [
  { slug: "accounts-passwords", title: "Accounts & Passwords" },
  { slug: "multi-factor", title: "Multi-factor authentication" },
];

describe("ArticleBreadcrumb", () => {
  it("lists Home and the topics, but not the article the h1 already names", () => {
    render(<ArticleBreadcrumb trail={trail} />);
    const nav = screen.getByRole("navigation", { name: "Breadcrumbs" });
    const items = within(within(nav).getByRole("list")).getAllByRole("listitem");
    expect(items.map((item) => [item.textContent, within(item).getByRole("link").getAttribute("href")])).toEqual([
      ["Home", "/"],
      ["Accounts & Passwords", "/topics/accounts-passwords"],
      ["Multi-factor authentication", "/topics/multi-factor"],
    ]);
    // Nothing is marked as the current page: every crumb is a real link.
    expect(nav.querySelector("[aria-current]")).toBeNull();
  });

  it("keeps each separator with the crumb after it, so a wrapped crumb doesn't strand one", () => {
    render(<ArticleBreadcrumb trail={trail} />);
    const items = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(items.map((item) => item.querySelector("svg") !== null)).toEqual([false, true, true]);
  });

  it("gives phones one link back to the article's own topic", () => {
    render(<ArticleBreadcrumb trail={trail} />);
    const back = screen.getByRole("link", { name: "Back to Multi-factor authentication" });
    expect(back.getAttribute("href")).toBe("/topics/multi-factor");
    expect(back.className).toContain("min-[791px]:hidden");
    expect(back.className).toContain("min-h-11");
    expect(screen.getByRole("list").className).toContain("max-[791px]:hidden");
  });

  it("goes back to Home when the article has no topic", () => {
    render(<ArticleBreadcrumb trail={[]} />);
    expect(screen.getByRole("link", { name: "Back to Home" }).getAttribute("href")).toBe("/");
  });

  it("has no axe violations", async () => {
    const { container } = render(<main><ArticleBreadcrumb trail={trail} /></main>);
    expect(await axeViolations(container)).toEqual([]);
  });
});
