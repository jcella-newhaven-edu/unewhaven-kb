import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ArticleText, OutlineLinks } from "@/components/ArticlePresentation";
import { prepareArticleBody } from "@/components/ArticleBody";

// One keyboard focus style for the site's own links and controls (app/globals.css): kb-focus, a
// 2px outline in --focus 2px outside, and kb-focus-inset, the same just inside, for links in a
// scrolling column. HeroUI's own controls keep HeroUI's ring.
const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");
const classes = (element: Element) => element.getAttribute("class")?.split(/\s+/) ?? [];

describe("the focus outline", () => {
  it("is one utility and an inset variant, which set the outline style too", () => {
    // HeroUI's outline-none sets Tailwind's outline-style variable to none, so outline-2 alone
    // draws nothing on a HeroUI control; the utilities set the whole outline.
    expect(css).toMatch(/@utility kb-focus \{\s*&:focus-visible,\s*&\[data-focus-visible\] \{\s*outline: 2px solid var\(--focus\);\s*outline-offset: 2px;/);
    expect(css).toMatch(/@utility kb-focus-inset \{\s*&:focus-visible,\s*&\[data-focus-visible\] \{\s*outline: 2px solid var\(--focus\);\s*outline-offset: -2px;/);
  });

  it("is on links in article text and, drawn inside, on the On this page links", () => {
    const body = prepareArticleBody({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "the portal", marks: [{ type: "link", attrs: { href: "https://example.edu/" } }] }] }],
    }).content;
    render(<ArticleText body={body} />);
    expect(classes(screen.getByRole("link", { name: "the portal" }))).toContain("kb-focus");

    render(<OutlineLinks headings={[{ id: "before-you-start", title: "Before you start", level: 2 }]} />);
    expect(classes(screen.getByRole("link", { name: "Before you start" }))).toContain("kb-focus-inset");
  });

  it("isn't written out by hand in the site's own code, apart from the home page's heavier ring", () => {
    const sources = ["components/TopicSidebar.tsx", "components/ArticlePresentation.tsx", "components/Navbar.tsx", "components/Footer.tsx", "app/admin/articles/revision-history.tsx", "app/browse-styles.ts", "app/admin/admin-styles.ts"];
    for (const file of sources) {
      const text = readFileSync(join(process.cwd(), file), "utf8");
      expect(text, file).not.toMatch(/focus-visible:outline-2/);
    }
    // The article's Topics links draw it inside, so the sidebar's scrolling column can't clip it.
    expect(readFileSync(join(process.cwd(), "components/TopicSidebar.tsx"), "utf8")).toMatch(/const topicLink = `\$\{sidebarLink\(\{ inset: true/);
  });

  it("is drawn inside an article's tab panel, which takes focus but has no HeroUI ring", () => {
    const body = readFileSync(join(process.cwd(), "components/ArticleBody.tsx"), "utf8");
    expect(body).toMatch(/<Tabs\.Panel [^>]*className="[^"]*\bkb-focus-inset\b/);
  });

  it("draws the home page search's gold outline: outline-solid undoes HeroUI's outline-none", () => {
    const home = readFileSync(join(process.cwd(), "app/page.tsx"), "utf8");
    for (const state of ["focus-visible", "data-[focus-visible]"]) {
      expect(home).toContain(`${state}:outline-solid ${state}:outline-offset-4 ${state}:outline-unh-secondary`);
    }
  });
});
