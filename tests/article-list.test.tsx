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

  it("has no axe violations", async () => {
    const { container } = render(<main><h1>All guides</h1><ArticleList articles={articles} /></main>);
    expect(await axeViolations(container)).toEqual([]);
  });
});
