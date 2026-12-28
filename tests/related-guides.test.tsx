import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import RelatedGuides from "@/components/RelatedGuides";
import { axeViolations } from "./axe";

const guides = [
  { slug: "set-up-duo", title: "Set up Duo", summary: "Add a second sign-in step.", audience: "everyone" as const },
  { slug: "wifi", title: "Connect to campus Wi-Fi", summary: "", audience: "everyone" as const },
];

describe("Related guides on an article page", () => {
  it("lists the guides in order under a level-2 heading, each a link titled by a level-3 heading", async () => {
    render(<RelatedGuides guides={guides} />);
    const section = screen.getByRole("region", { name: "Related guides" });
    expect(within(section).getByRole("heading", { level: 2, name: "Related guides" })).toBeTruthy();
    const links = within(section).getAllByRole("link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Set up DuoAdd a second sign-in step.", "/articles/set-up-duo"],
      ["Connect to campus Wi-Fi", "/articles/wifi"],
    ]);
    expect(within(section).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent))
      .toEqual(["Set up Duo", "Connect to campus Wi-Fi"]);
    expect(await axeViolations()).toEqual([]);
  });

  it("renders nothing when there are no guides, so no empty heading shows", () => {
    const { container } = render(<RelatedGuides guides={[]} />);
    expect(container.innerHTML).toBe("");
  });

  it("comes after the body and before the feedback card, with the Help Desk panel last", () => {
    const page = readFileSync(join(process.cwd(), "app/articles/[slug]/page.tsx"), "utf8");
    const order = ["<ArticleText", "<RelatedGuides", "<ArticleFeedback", "<NeedMoreHelp"].map((tag) => page.indexOf(tag));
    expect(order.every((position) => position > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
});
