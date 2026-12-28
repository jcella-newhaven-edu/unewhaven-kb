import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ArticleList from "@/app/article-list";
import { groupByLetter } from "@/app/articles/a-to-z";
import AToZIndex from "@/app/articles/a-to-z-index";
import GuideColumns from "@/app/guide-columns";
import { groupGuides } from "@/app/topics/guide-groups";
import { ArticleHeader } from "@/components/ArticlePresentation";
import AudienceChip from "@/components/AudienceChip";
import NeedMoreHelp from "@/components/NeedMoreHelp";
import RelatedGuides from "@/components/RelatedGuides";
import {
  audienceBadgeText,
  audienceFilterPhrase,
  audienceName,
  audiencesForFilter,
  isArticleAudience,
  matchesAudienceFilter,
  parseAudienceFilter,
  parseChosenAudienceFilter,
  type ArticleAudience,
} from "@/lib/article-audience";
import { SUPPORT_CONTACTS, supportContactsFor } from "@/lib/site-links";
import { articleStructuredData } from "@/lib/structured-data";
import { axeViolations } from "./axe";

/** An element's text as a screen reader reads it, spaces collapsed. */
const spoken = (element: Element) => element.textContent?.replace(/\s+/g, " ").trim();

describe("article audiences", () => {
  it("are everyone, students or faculty and staff, and nothing else", () => {
    for (const value of ["everyone", "students", "faculty_staff"]) expect(isArticleAudience(value), value).toBe(true);
    for (const value of ["", "Students", "faculty-staff", "staff", null, undefined, 1]) expect(isArticleAudience(value), String(value)).toBe(false);
  });

  it("label only the guides that aren't for everyone", () => {
    expect(audienceBadgeText("students")).toBe("For students");
    expect(audienceBadgeText("faculty_staff")).toBe("For faculty and staff");
    expect(audienceBadgeText("everyone")).toBeNull();
    expect(audienceBadgeText(undefined)).toBeNull();
    expect(["everyone", "students", "faculty_staff"].map((value) => audienceName(value as ArticleAudience)))
      .toEqual(["Everyone", "Students", "Faculty and staff"]);
  });
});

describe("the Audience filter", () => {
  it("reads ?audience=, defaulting to All for anything it doesn't know", () => {
    expect(parseAudienceFilter("students")).toBe("students");
    expect(parseAudienceFilter("faculty-staff")).toBe("faculty-staff");
    expect(parseAudienceFilter(["faculty-staff", "students"])).toBe("faculty-staff");
    for (const value of [undefined, null, "", "all", "faculty_staff", "everyone", "STUDENTS"]) {
      expect(parseAudienceFilter(value), String(value)).toBe("all");
    }
  });

  it("tells a chosen filter, All included, from none, for search", () => {
    expect(parseChosenAudienceFilter("all")).toBe("all");
    expect(parseChosenAudienceFilter("students")).toBe("students");
    expect(parseChosenAudienceFilter(["faculty-staff", "all"])).toBe("faculty-staff");
    for (const value of [undefined, null, "", "staff", "faculty_staff", "ALL"]) {
      expect(parseChosenAudienceFilter(value), String(value)).toBeNull();
    }
  });

  it("keeps the guides for everyone and hides only the other group's", () => {
    expect(audiencesForFilter("all")).toBeNull();
    expect(audiencesForFilter("students")).toEqual(["everyone", "students"]);
    expect(audiencesForFilter("faculty-staff")).toEqual(["everyone", "faculty_staff"]);
    const shown = (filter: Parameters<typeof matchesAudienceFilter>[1]) =>
      (["everyone", "students", "faculty_staff"] as const).filter((audience) => matchesAudienceFilter(audience, filter));
    expect(shown("all")).toEqual(["everyone", "students", "faculty_staff"]);
    expect(shown("students")).toEqual(["everyone", "students"]);
    expect(shown("faculty-staff")).toEqual(["everyone", "faculty_staff"]);
    // A guide from data without the field counts as for everyone.
    expect(matchesAudienceFilter(undefined, "students")).toBe(true);
    expect([audienceFilterPhrase("all"), audienceFilterPhrase("students"), audienceFilterPhrase("faculty-staff")])
      .toEqual(["", "for students", "for faculty and staff"]);
  });
});

describe("AudienceChip", () => {
  it("says who the guide is for in words, with a decorative icon, and renders nothing for everyone", () => {
    const { container, rerender } = render(<AudienceChip audience="students" />);
    expect(container.textContent?.trim()).toBe("For students");
    expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    rerender(<AudienceChip audience="faculty_staff" separated />);
    // The comma is for screen readers only, after a title in the same link or heading.
    expect(container.textContent?.replace(/\s+/g, " ")).toBe(", For faculty and staff");
    expect(container.querySelector(".sr-only")?.textContent).toBe(",");
    // A real space before the label, where a long title wraps, outside the label itself.
    expect(container.querySelector("[data-audience]")?.previousSibling?.textContent).toBe(" ");
    rerender(<AudienceChip audience="everyone" />);
    expect(container.innerHTML).toBe("");
  });

  it("never marks itself with a coloured edge bar, only a full outline", () => {
    const html = renderToStaticMarkup(<AudienceChip audience="students" />);
    expect(html).not.toMatch(/border-[sltrbe]-|border-(?:inline|block)/);
    expect(html).toContain("rounded-full border border-kb-line");
  });

  it("is HeroUI's Chip, a plain non-interactive <span>, in the site's colours at both sizes", () => {
    const { container, rerender } = render(<AudienceChip audience="students" />);
    const chip = container.querySelector("[data-slot='chip']")!;
    expect(chip.tagName).toBe("SPAN");
    expect(chip.className).toMatch(/\bchip\b/);
    expect(chip.className).toContain("bg-kb-highlight");
    expect(chip.className).toContain("text-kb-heading");
    expect(chip.className).toContain("text-xs");
    expect(chip.querySelector("[data-slot='chip-label']")?.textContent?.trim()).toBe("For students");
    expect(chip.querySelector("[tabindex], a, button")).toBeNull();
    rerender(<AudienceChip audience="faculty_staff" size="md" />);
    expect(container.querySelector("[data-slot='chip']")?.className).toContain("text-[0.8125rem]");
    expect(container.querySelector("[data-slot='chip'] svg")?.getAttribute("class")).toContain("size-3.5");
  });

  it("keeps its 1.35 line height through Chip's class merging, at both sizes", () => {
    // tailwind-merge drops a separate leading-* before a text-* size, which left HeroUI's 20px line
    // height and made rows with a label 2px taller than rows without one.
    for (const [size, font] of [["sm", "text-xs/[1.35]"], ["md", "text-[0.8125rem]/[1.35]"]] as const) {
      const { container, unmount } = render(<AudienceChip audience="students" size={size} />);
      const classes = container.querySelector("[data-slot='chip']")!.className.split(/\s+/);
      expect(classes).toContain(font);
      expect(classes.filter((c) => /^leading-/.test(c))).toEqual([]);
      unmount();
    }
  });
});

describe("audience labels in lists", () => {
  const guides = [
    { slug: "wifi", title: "Connect to Wi-Fi", summary: "On campus.", audience: "everyone" as const },
    { slug: "canvas", title: "Submit an assignment", summary: "", audience: "students" as const },
    { slug: "grades", title: "Post final grades", summary: "", audience: "faculty_staff" as const },
  ];

  it("sit in each title's heading, inside its link, only when the guide isn't for everyone", async () => {
    const { container } = render(<main><ArticleList articles={guides} /></main>);
    expect(screen.getAllByRole("heading", { level: 2 }).map(spoken)).toEqual([
      "Connect to Wi-Fi",
      "Submit an assignment, For students",
      "Post final grades, For faculty and staff",
    ]);
    expect(screen.getByRole("link", { name: /Submit an assignment, For students/ })).toHaveProperty("pathname", "/articles/canvas");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("go with related guides", () => {
    render(<RelatedGuides guides={guides} />);
    expect(within(screen.getByRole("region", { name: "Related guides" })).getAllByRole("heading", { level: 3 })
      .map(spoken)).toContain("Post final grades, For faculty and staff");
  });

  it("follow titles on the All guides and Topics pages", async () => {
    const { container } = render(<main><h1>All guides</h1><AToZIndex groups={groupByLetter(guides)} /></main>);
    expect(screen.getByRole("link", { name: "Submit an assignment, For students" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Connect to Wi-Fi" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    const grouped = groupGuides(
      [{ slug: "teaching", title: "Teaching", icon: "book-open", description: "", subtopics: [] }],
      guides.map((guide) => ({ ...guide, topicSlugs: ["teaching"] })),
    );
    expect(grouped.topics[0].allGuides.map(({ audience }) => audience)).toEqual(["everyone", "students", "faculty_staff"]);
    const columns = render(<GuideColumns guides={grouped.topics[0].allGuides} />);
    expect(within(columns.container).getByRole("link", { name: "Post final grades, For faculty and staff" })).toBeTruthy();
  });
});

describe("an article's audience", () => {
  it("shows under the title, outside the h1, only when it isn't for everyone", async () => {
    const { container, rerender } = render(
      <main><ArticleHeader title="Post final grades" summary="At the end of term." audience="faculty_staff" /></main>,
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Post final grades");
    const label = screen.getByText("For faculty and staff");
    // After the title and before the summary, as its own paragraph, so print keeps it there too.
    expect(label.closest("p")?.previousElementSibling?.tagName).toBe("H1");
    expect(label.closest("p")?.nextElementSibling?.textContent).toBe("At the end of term.");
    expect(label.closest("[class*='print:hidden']")).toBeNull();
    expect(await axeViolations(container)).toEqual([]);

    rerender(<main><ArticleHeader title="Connect to Wi-Fi" summary="" audience="everyone" /></main>);
    expect(container.textContent).toBe("Connect to Wi-Fi");
  });

  it("is in the structured data as a schema.org Audience, and left out for everyone", () => {
    const article = { slug: "post-grades", title: "Post final grades", summary: "", updated: new Date("2026-12-20T00:00:00Z"), publishedAt: null };
    const techArticle = (audience: ArticleAudience) =>
      (articleStructuredData({ ...article, audience }, [])["@graph"][1] as Record<string, unknown>).audience;
    expect(techArticle("faculty_staff")).toEqual({ "@type": "Audience", audienceType: "Faculty and staff" });
    expect(techArticle("students")).toEqual({ "@type": "Audience", audienceType: "Students" });
    expect(techArticle("everyone")).toBeUndefined();
  });
});

describe("the Help Desk panel on a guide for one group", () => {
  const teams = () => screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent);

  it("lists that group's team first, and keeps the usual order otherwise", async () => {
    const { container, rerender } = render(<main><NeedMoreHelp audience="students" /></main>);
    expect(teams()).toEqual(["Students: Student Technical Support", "Faculty and staff: Help Desk"]);
    expect(await axeViolations(container)).toEqual([]);
    rerender(<main><NeedMoreHelp audience="faculty_staff" /></main>);
    expect(teams()).toEqual(["Faculty and staff: Help Desk", "Students: Student Technical Support"]);
    for (const audience of ["everyone", undefined] as const) {
      rerender(<main><NeedMoreHelp audience={audience} /></main>);
      expect(teams()).toEqual(["Faculty and staff: Help Desk", "Students: Student Technical Support"]);
    }
  });

  it("only reorders the contacts, never changing or dropping one", () => {
    for (const audience of ["everyone", "students", "faculty_staff"] as const) {
      const ordered = supportContactsFor(audience);
      expect([...ordered].sort((a, b) => a.team.localeCompare(b.team)))
        .toEqual([...SUPPORT_CONTACTS].sort((a, b) => a.team.localeCompare(b.team)));
    }
    expect(supportContactsFor("everyone")).toBe(SUPPORT_CONTACTS);
    // Each team names the group it serves, in the same words as its heading.
    expect(SUPPORT_CONTACTS.map(({ audience, serves }) => [audience, serves]))
      .toEqual([["Faculty and staff", "faculty_staff"], ["Students", "students"]]);
  });
});

describe("audience labels in print", () => {
  it("keep a visible edge on paper, where the highlight fill is white", () => {
    const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");
    const print = css.slice(css.indexOf("@media print"));
    expect(print).toMatch(/--kb-line: #8a8a8a;/);
    expect(print).toMatch(/--kb-heading: #000000;/);
  });
});
