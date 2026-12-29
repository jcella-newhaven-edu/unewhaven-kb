import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { JSONContent } from "@tiptap/core";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import ArticleList from "@/app/article-list";
import { sidebarLink } from "@/app/browse-styles";
import { prepareArticleBody } from "@/components/ArticleBody";
import { ArticleText } from "@/components/ArticlePresentation";
import Footer from "@/components/Footer";
import SupportContacts from "@/components/SupportContacts";
import { axeViolations } from "./axe";

const classes = (element: Element) => String(element.className).split(/\s+/);
const source = (file: string) => readFileSync(join(process.cwd(), file), "utf8");
const text = (value: string): JSONContent => ({ type: "text", text: value });
const paragraph = (value: string): JSONContent => ({ type: "paragraph", content: [text(value)] });

function renderBody(content: JSONContent[]) {
  return render(<ArticleText body={prepareArticleBody({ type: "doc", content }).content} />);
}

describe("an article's tabs", () => {
  const tabs: JSONContent = {
    type: "articleTabs",
    content: [
      { type: "articleTab", attrs: { label: "Windows" }, content: [paragraph("Open Start.")] },
      { type: "articleTab", attrs: { label: "macOS" }, content: [paragraph("Open Finder.")] },
    ],
  };

  it("mark the selected tab by a shaded background and bold text, never a bar under it", () => {
    const { container } = renderBody([tabs]);
    expect(container.querySelector(".tabs__indicator")).toBeNull();
    const selected = screen.getByRole("tab", { name: "Windows" });
    expect(selected.getAttribute("aria-selected")).toBe("true");
    expect(classes(selected)).toEqual(expect.arrayContaining([
      "data-[selected=true]:bg-kb-highlight", "data-[selected=true]:font-bold", "data-[selected=true]:text-kb-heading",
    ]));
  });

  it("keep each tab's name to its label, though a bold copy holds its width", () => {
    renderBody([tabs]);
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["WindowsWindows", "macOSmacOS"]);
    // The copy is hidden from screen readers, so the names are the labels once.
    expect(screen.getByRole("tab", { name: "macOS" })).toBeTruthy();
  });

  it("are 44px tall on phones and touch screens, with the focus outline inside the tab and the panel", () => {
    renderBody([tabs]);
    const tab = screen.getByRole("tab", { name: "macOS" });
    expect(classes(tab)).toEqual(expect.arrayContaining(["h-10", "touch:h-11", "kb-focus-inset"]));
    expect(classes(screen.getByRole("tabpanel"))).toContain("kb-focus-inset");
  });

  it("have no axe violations", async () => {
    const { container } = renderBody([tabs]);
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("an article's code block", () => {
  it("is a named region that shades a cut-off end, as a table does", () => {
    const { container } = renderBody([{ type: "codeBlock", attrs: { language: "bash" }, content: [text("sample-client --install")] }]);
    const region = screen.getByRole("region", { name: "Code example (bash)" });
    expect(region.tagName).toBe("PRE");
    expect(region.tabIndex).toBe(0);
    const frame = region.parentElement!;
    expect(classes(frame)).toContain("group/scroll");
    expect([...frame.querySelectorAll("[data-scroll-shade]")].map((shade) => shade.getAttribute("data-scroll-shade"))).toEqual(["start", "end"]);
    expect(container.querySelector("code")?.textContent).toBe("sample-client --install");
  });
});

describe("an article's running text", () => {
  it("is capped at 36rem, while tables keep the column's full width", () => {
    const { container } = renderBody([
      paragraph("A step."),
      { type: "bulletList", content: [{ type: "listItem", content: [paragraph("An item.")] }] },
      { type: "blockquote", content: [paragraph("A quote.")] },
      { type: "table", content: [{ type: "tableRow", content: [{ type: "tableHeader", content: [paragraph("Head")] }] }, { type: "tableRow", content: [{ type: "tableCell", content: [paragraph("Cell")] }] }] },
    ]);
    expect(classes(screen.getByText("A step."))).toContain("max-w-xl");
    expect(classes(container.querySelector("ul")!)).toContain("max-w-xl");
    expect(classes(container.querySelector("blockquote")!)).toContain("max-w-xl");
    // The table drops the cap for the paragraphs in its cells.
    expect(classes(container.querySelector("table")!)).toContain("[&_p]:max-w-none");
  });
});

describe("a numbered guide list", () => {
  it("keeps its step numbers on phones, beside the title and summary", () => {
    render(<ArticleList ordered articles={[{ slug: "a", title: "First", summary: "Do this first." }, { slug: "b", title: "Second", summary: "" }]} />);
    const links = screen.getAllByRole("link");
    const number = links[1].querySelector("[aria-hidden='true']")!;
    expect(number.textContent).toBe("2");
    expect(String(number.className)).not.toMatch(/hidden/);
    // The row stays a row; only the text beside the number stacks on phones.
    expect(classes(links[1])).not.toContain("max-phone:flex-col");
  });
});

describe("the footer", () => {
  it("stacks on phones: the office on two lines, then a two-column grid of 44px links", async () => {
    const { container } = render(<Footer />);
    const nav = screen.getByRole("navigation", { name: "Footer navigation" });
    expect(classes(nav)).toEqual(expect.arrayContaining(["max-md:grid", "max-md:grid-cols-2"]));
    for (const link of within(nav).getAllByRole("link")) {
      expect(classes(link)).toEqual(expect.arrayContaining(["max-md:min-h-11", "touch:min-h-11"]));
    }
    const office = container.querySelector("footer p")!;
    expect(office.textContent).toBe("University of New Haven / Office of Information Technology");
    expect([...office.querySelectorAll("span:not([aria-hidden])")].map((part) => classes(part))).toEqual([["max-md:block"], ["max-md:block"]]);
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("the support contacts", () => {
  it("give every team the same label column, so stacked details line up", () => {
    const { container } = render(<SupportContacts headingLevel={3} />);
    const lists = [...container.querySelectorAll("dl")];
    expect(lists.length).toBeGreaterThan(1);
    for (const list of lists) expect(classes(list)).toContain("grid-cols-[4.5em_minmax(0,1fr)]");
  });
});

describe("side-column choices", () => {
  it("write the selected state once, as a shaded background and bold text, for links and TagGroup choices", () => {
    const link = sidebarLink().split(" ");
    expect(link).toEqual(expect.arrayContaining([
      "aria-[current=page]:bg-kb-highlight", "aria-[current=page]:font-bold",
      "data-[selected=true]:bg-kb-highlight", "data-[selected=true]:font-bold",
      "touch:min-h-11",
    ]));
    expect(link.filter((name) => /border-s-|border-l-|before:|(^|:)underline$/.test(name))).toEqual([]);
  });

  it("are the same style on the Topics page, Search and an article's Topics column", () => {
    for (const file of ["app/topics/topic-browser.tsx", "app/search/refine-results.tsx", "components/TopicSidebar.tsx"]) {
      const code = source(file);
      expect(code, file).toContain("sidebarLink(");
      expect(code, file).not.toMatch(/aria-\[current=page\]:bg-kb-highlight/);
    }
  });

  it("sit in one shared layout with a HeroUI Disclosure picker on phones, on Topics and on Search", () => {
    for (const file of ["app/topics/topic-browser.tsx", "app/search/page.tsx"]) expect(source(file), file).toContain("BrowseSidebarLayout");
    for (const file of ["app/topics/topic-browser.tsx", "app/search/refine-results.tsx"]) expect(source(file), file).toContain("SidebarPicker");
    expect(source("app/topics/topic-browser.tsx")).not.toContain("<details");
  });

  it("share one Filters picker between Search and the admin Articles page, not a copy of it", () => {
    for (const file of ["app/search/refine-results.tsx", "app/admin/articles-toolbar.tsx"]) {
      const code = source(file);
      expect(code, file).toContain("<SidebarPicker");
      expect(code, file).toContain("<FiltersSummary");
      expect(code, file).not.toContain("<Disclosure");
      expect(code, file).not.toContain("rounded-full bg-kb-highlight px-2 text-xs font-bold");
    }
  });
});

describe("the article page's side columns", () => {
  it("are plain boxes around their named navigation, not unnamed <aside> landmarks", () => {
    for (const file of ["components/TopicSidebar.tsx", "app/articles/[slug]/page.tsx"]) expect(source(file), file).not.toMatch(/<aside\s/);
  });
});

describe("the external-link arrow", () => {
  function files(dir: string): string[] {
    return readdirSync(join(process.cwd(), dir)).flatMap((name) => {
      const path = join(dir, name);
      return statSync(join(process.cwd(), path)).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
    });
  }

  it("is drawn by ExternalLinkIcon alone", () => {
    const users = [...files("app"), ...files("components")].filter((file) => /ArrowUpRightIcon/.test(source(file)));
    expect(users).toEqual(["components/ExternalLinkIcon.tsx"]);
    expect(source("components/ExternalLinkIcon.tsx")).toContain("@heroicons/react/20/solid");
  });
});
