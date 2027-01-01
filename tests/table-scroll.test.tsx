import type { JSONContent } from "@tiptap/core";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import { prepareArticleBody } from "@/components/ArticleBody";
import { ArticleText } from "@/components/ArticlePresentation";
import TableScroll from "@/components/TableScroll";
import { axeViolations } from "./axe";

const paragraph = (text: string): JSONContent => ({ type: "paragraph", content: [{ type: "text", text }] });
const table = (rows: string[][]): JSONContent => ({
  type: "table",
  content: rows.map((cells, index) => ({
    type: "tableRow",
    content: cells.map((cell) => ({ type: index ? "tableCell" : "tableHeader", content: [paragraph(cell)] })),
  })),
});

// jsdom has no layout, so the region's sizes are set by hand.
function layOut(element: HTMLElement, { scrollWidth, clientWidth }: { scrollWidth: number; clientWidth: number }) {
  Object.defineProperty(element, "scrollWidth", { configurable: true, value: scrollWidth });
  Object.defineProperty(element, "clientWidth", { configurable: true, value: clientWidth });
}

function scrollTo(element: HTMLElement, left: number) {
  element.scrollLeft = left;
  fireEvent.scroll(element);
}

describe("TableScroll", () => {
  it("is a named region that takes keyboard focus, with the focus ring on its border", () => {
    render(<TableScroll label="Plans table"><table><tbody><tr><td>Basic</td></tr></tbody></table></TableScroll>);
    const region = screen.getByRole("region", { name: "Plans table" });
    expect(region.tabIndex).toBe(0);
    expect(region.className).toContain("overflow-x-auto");
    expect(region.parentElement?.className).toContain("has-[[role=region]:focus-visible]:outline-2");
  });

  it("shades the end edge while there are columns to scroll to, and the first column once scrolled", () => {
    render(<TableScroll label="Plans table"><table><tbody><tr><td>Basic</td></tr></tbody></table></TableScroll>);
    const region = screen.getByRole("region", { name: "Plans table" });
    const frame = region.parentElement!;
    expect(frame.dataset).not.toHaveProperty("more");

    layOut(region, { scrollWidth: 600, clientWidth: 300 });
    scrollTo(region, 0);
    expect(frame.dataset).toMatchObject({ more: "true" });
    expect(frame.dataset).not.toHaveProperty("before");

    scrollTo(region, 150);
    expect(frame.dataset).toMatchObject({ more: "true", before: "true" });

    scrollTo(region, 300);
    expect(frame.dataset).toMatchObject({ before: "true" });
    expect(frame.dataset).not.toHaveProperty("more");
    // The end shade is the shared ScrollShade, shown by the frame's data-more.
    expect(frame.className).toContain("group/scroll");
    expect(frame.querySelector("[data-scroll-shade=end]")?.className).toContain("group-data-[more]/scroll:opacity-100");
  });

  it("shades nothing when the table fits", () => {
    render(<TableScroll label="Plans table"><table><tbody><tr><td>Basic</td></tr></tbody></table></TableScroll>);
    const region = screen.getByRole("region", { name: "Plans table" });
    layOut(region, { scrollWidth: 300, clientWidth: 300 });
    scrollTo(region, 0);
    expect(Object.keys(region.parentElement!.dataset)).toEqual([]);
  });
});

describe("article tables", () => {
  const body = prepareArticleBody({
    type: "doc",
    content: [table([["Network", "Sign-in", "Notes"], ["Secure", "University account", "Encrypted."], ["Guest", "Accept the terms", "Not encrypted."]])],
  }).content;

  it("keep the first column in view with an opaque background", () => {
    render(<ArticleText body={body} />);
    const grid = within(screen.getByRole("region", { name: "Guide table 1" })).getByRole("table");
    for (const row of within(grid).getAllByRole("row")) {
      const first = row.firstElementChild as HTMLElement;
      expect(first.className).toContain("first:sticky");
      expect(first.className).toContain("first:start-0");
      expect(first.className).toMatch(/first:bg-(kb-panel|\(--kb-surface,var\(--background\)\))/);
    }
    // Words never break inside a cell; cells are narrower on phones than from sm up.
    expect(grid.className).toContain("wrap-break-word");
    expect(within(grid).getAllByRole("cell")[0].className).toContain("first:min-w-24");
  });

  it("have no axe violations", async () => {
    const { container } = render(<main><ArticleText body={body} /></main>);
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("a table's sticky first column", () => {
  // jsdom has no Web Animations, which HeroUI's tabs use.
  beforeAll(() => {
    if (!Element.prototype.getAnimations) Element.prototype.getAnimations = () => [];
  });

  const grid = table([["Network", "Notes"], ["Secure", "Encrypted."]]);
  const classes = (element: Element) => element.className.split(/\s+/);
  // What the table is seen against: the nearest element around it that paints a background.
  function backdrop(cell: Element) {
    for (let element = cell.parentElement; element; element = element.parentElement) {
      if (classes(element).some((name) => /^(bg-|\[background-color:)/.test(name))) return element;
    }
    return null;
  }
  function firstBodyCell(content: JSONContent) {
    const { container } = render(<ArticleText body={prepareArticleBody({ type: "doc", content: [content] }).content} />);
    const cell = container.querySelector("tbody tr > td:first-child")!;
    // Opaque, in the colour its box sets as --kb-surface, or the page's background.
    expect(classes(cell)).toContain("first:bg-(--kb-surface,var(--background))");
    return cell;
  }

  it("is the page's background on the page", () => {
    expect(backdrop(firstBodyCell(grid))).toBeNull();
  });

  it.each([
    ["a tab", { type: "articleTabs", content: [
      { type: "articleTab", attrs: { label: "Campus" }, content: [grid] },
      { type: "articleTab", attrs: { label: "Home" }, content: [paragraph("Use the VPN.")] },
    ] }],
    ["an accordion section", { type: "articleAccordion", content: [{ type: "articleAccordionItem", attrs: { title: "Networks" }, content: [grid] }] }],
  ])("is the panel colour in %s, as the box around it is", (_name, content) => {
    expect(classes(backdrop(firstBodyCell(content))!)).toEqual(expect.arrayContaining(["bg-kb-panel", "[--kb-surface:var(--kb-panel)]"]));
  });

  it.each(["accent", "success", "warning", "danger"])("is the %s callout's tint, in light and dark, as the callout is", (status) => {
    const callout = classes(backdrop(firstBodyCell({ type: "articleAlert", attrs: { status }, content: [grid] }))!);
    expect(callout).toEqual(expect.arrayContaining([
      "[background-color:var(--kb-surface)]",
      "[--kb-surface:color-mix(in_srgb,var(--kb-panel),var(--kb-alert-tone)_9%)]",
      "dark:[--kb-surface:color-mix(in_srgb,var(--kb-panel),var(--kb-alert-tone)_12%)]",
    ]));
    // Nothing paints the callout another colour in dark mode.
    expect(callout.filter((name) => /^dark:(bg-|\[background)/.test(name))).toEqual([]);
  });
});
