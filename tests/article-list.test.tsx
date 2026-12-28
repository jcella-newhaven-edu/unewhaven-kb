import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import ArticleList from "@/app/article-list";
import { axeViolations } from "./axe";

const articles = [
  {
    slug: "connect-to-the-vpn",
    title: "Connect to the VPN from off campus",
    summary: "Reach campus-only resources when you're away.",
    topicTitle: "Wi-Fi & Network",
  },
  {
    slug: "reset-a-forgotten-password",
    title: "Reset a forgotten password",
    summary: "",
    topicTitle: "Password resets",
  },
  { slug: "my account", title: "My account is locked", summary: "What to do if you see a locked account message." },
];

describe("ArticleList", () => {
  it("lists the guides in one list, in the order given, each row one link", () => {
    render(<ArticleList articles={articles} />);
    const items = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(items.map((item) => within(item).getByRole("heading", { level: 2 }).textContent)).toEqual([
      "Connect to the VPN from off campus",
      "Reset a forgotten password",
      "My account is locked",
    ]);
    expect(items.map((item) => within(item).getAllByRole("link").map((link) => link.getAttribute("href")))).toEqual([
      ["/articles/connect-to-the-vpn"],
      ["/articles/reset-a-forgotten-password"],
      ["/articles/my%20account"],
    ]);
  });

  it("shows the summary and topic when there are any", () => {
    render(<ArticleList articles={articles} />);
    const [vpn, reset, locked] = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(vpn.textContent).toBe("Connect to the VPN from off campusReach campus-only resources when you're away.Wi-Fi & Network");
    // No summary paragraph for an empty summary.
    expect(reset.querySelectorAll("p")).toHaveLength(1);
    expect(reset.textContent).toBe("Reset a forgotten passwordPassword resets");
    // No topic: no empty meta line.
    expect(locked.querySelectorAll("p")).toHaveLength(1);
    expect(locked.textContent).toBe("My account is lockedWhat to do if you see a locked account message.");
  });

  it("can use level 3 headings under a section heading", () => {
    render(<ArticleList articles={articles} heading="h3" />);
    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(3);
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
  });

  it("stays one column of divided rows unless asked for columns", () => {
    render(<ArticleList articles={articles} />);
    const list = screen.getByRole("list");
    expect(list.className).toContain("divide-y");
    expect(list.className).not.toContain("grid-cols-2");
    for (const item of within(list).getAllByRole("listitem")) expect(item.getAttribute("class")).toBeNull();
  });

  it("with columns, becomes cards two to a row from 56rem, in the same order, each still one link", async () => {
    const { container } = render(<main><h1>Getting started</h1><ArticleList articles={articles} ordered columns /></main>);
    const list = screen.getByRole("list");
    expect(list.tagName).toBe("OL");
    const classes = list.className.split(/\s+/);
    // Narrower than 56rem it's the usual divided list.
    expect(classes).toEqual(expect.arrayContaining(["divide-y", "rounded-2xl", "border"]));
    expect(classes).toEqual(expect.arrayContaining(["min-[56rem]:grid", "min-[56rem]:grid-cols-2", "min-[56rem]:divide-y-0", "min-[56rem]:border-0"]));
    const items = within(list).getAllByRole("listitem");
    expect(items.map((item) => within(item).getByRole("heading").textContent)).toEqual([
      "Connect to the VPN from off campus",
      "Reset a forgotten password",
      "My account is locked",
    ]);
    for (const item of items) {
      expect(item.className).toContain("min-[56rem]:border");
      expect(within(item).getAllByRole("link")).toHaveLength(1);
      // The link fills the card, so the whole card is the target and cards in a row match.
      expect(within(item).getByRole("link").className).toContain("h-full");
    }
    expect(await axeViolations(container)).toEqual([]);
  });

  it("has no axe violations", async () => {
    const { container } = render(<main><h1>All guides</h1><ArticleList articles={articles} /></main>);
    expect(await axeViolations(container)).toEqual([]);
  });
});
