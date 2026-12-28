import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Breadcrumbs } from "@heroui/react";
import ArticleBreadcrumb from "@/components/ArticleBreadcrumb";
import ArticleFeedback from "@/components/ArticleFeedback";
import { ArticleHeader, MobileOutline, OutlineHelpLink } from "@/components/ArticlePresentation";
import NeedMoreHelp from "@/components/NeedMoreHelp";
import PageBreadcrumbs, { BREADCRUMBS_LABEL } from "@/components/PageBreadcrumbs";
import { endCard, endCardHeading } from "@/components/end-card-styles";
import { browseStyles } from "@/app/browse-styles";
import { axeViolations } from "./axe";

vi.mock("@/app/articles/feedback-actions", () => ({ submitArticleFeedback: vi.fn() }));

const headings = [
  { id: "before-you-start", title: "Before you start", level: 2 as const },
  { id: "still-need-help", title: "Still need help?", level: 2 as const },
];

describe("the end of an article", () => {
  it("gives the feedback card and the Help Desk panel one look, under different headings", () => {
    render(<><ArticleFeedback slug="vpn" /><NeedMoreHelp /></>);
    const feedback = screen.getByRole("region", { name: "Was this article helpful?" });
    const help = screen.getByRole("region", { name: "Contact the Help Desk" });
    for (const card of [feedback, help]) {
      for (const style of endCard.split(" ")) expect(card.className.split(" ")).toContain(style);
      expect(within(card).getByRole("heading", { level: 2 }).className).toBe(endCardHeading);
    }
  });

  it("keeps the Help Desk heading id the outline links to", () => {
    render(<NeedMoreHelp />);
    expect(screen.getByRole("heading", { name: "Contact the Help Desk" }).id).toBe("need-more-help-heading");
  });
});

describe("the article outline", () => {
  it("links to the Help Desk panel", () => {
    render(<OutlineHelpLink targetId="need-more-help-heading" />);
    expect(screen.getByRole("link", { name: "Contact the Help Desk" }).getAttribute("href")).toBe("#need-more-help-heading");
  });

  it("is a native disclosure on narrow screens, with a 44-pixel summary and HeroUI's chevron", () => {
    const { container } = render(<MobileOutline headings={headings} helpTargetId="need-more-help-heading" />);
    const details = container.querySelector("details")!;
    const summary = details.querySelector("summary")!;
    expect(summary.textContent).toBe("On this page");
    expect(summary.className).toContain("min-h-11");
    // The browser's triangle is hidden in favour of the chevron, which screen readers skip.
    expect(summary.className).toContain("list-none");
    expect(summary.className).toContain("[&::-webkit-details-marker]:hidden");
    expect(summary.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    expect(details.open).toBe(false);

    fireEvent.click(summary);
    expect(details.open).toBe(true);
    const links = within(details).getAllByRole("link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Before you start", "#before-you-start"],
      ["Still need help?", "#still-need-help"],
      ["Contact the Help Desk", "#need-more-help-heading"],
    ]);
  });

  it("leaves out the Help Desk link where there is no panel to go to, such as the draft preview", () => {
    const onJump = vi.fn();
    const { container } = render(<MobileOutline headings={headings} onJump={onJump} />);
    container.querySelector("details")!.open = true;
    expect(screen.queryByRole("link", { name: "Contact the Help Desk" })).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "Before you start" }));
    expect(onJump).toHaveBeenCalledWith("before-you-start");
  });

  it("has no axe violations", async () => {
    const { container } = render(<main><MobileOutline headings={headings} helpTargetId="need-more-help-heading" /></main>);
    container.querySelector("details")!.open = true;
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("the article title", () => {
  it("is smaller on phones and balances its lines, in the other page titles' weight", () => {
    render(<ArticleHeader title="Connect to the secure campus wireless network" summary="" />);
    const title = screen.getByRole("heading", { level: 1 });
    // text-article-title (globals.css): 26px to 40px, where the other page titles' text-title is
    // 32px to 47px, with the same weight (800) and tracking.
    expect(title.className.split(" ")).toContain("text-article-title");
    expect(browseStyles.heading.split(" ")).toContain("text-title");
    expect(title.className).toContain("text-balance");
    const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");
    for (const property of ["letter-spacing: -0.045em", "font-weight: 800"]) {
      const [name, value] = property.split(": ");
      expect(css).toContain(`--text-title--${name}: ${value};`);
      expect(css).toContain(`--text-article-title--${name}: ${value};`);
    }
    expect(title.className).not.toContain("font-bold");
  });
});

describe("breadcrumb landmarks", () => {
  it("share one name on article pages and on the other pages", () => {
    render(
      <>
        <PageBreadcrumbs>
          <Breadcrumbs.Item href="/">Home</Breadcrumbs.Item>
          <Breadcrumbs.Item>All guides</Breadcrumbs.Item>
        </PageBreadcrumbs>
        <ArticleBreadcrumb trail={[{ slug: "wifi", title: "Wi-Fi & Network" }]} />
      </>,
    );
    const navs = screen.getAllByRole("navigation", { name: BREADCRUMBS_LABEL });
    expect(navs).toHaveLength(2);
    expect(within(navs[0]).getByRole("link", { name: "Home" }).getAttribute("href")).toBe("/");
  });

  it("have no axe violations", async () => {
    const { container } = render(
      <main>
        <PageBreadcrumbs>
          <Breadcrumbs.Item href="/">Home</Breadcrumbs.Item>
          <Breadcrumbs.Item>Search</Breadcrumbs.Item>
        </PageBreadcrumbs>
      </main>,
    );
    expect(await axeViolations(container)).toEqual([]);
  });
});
