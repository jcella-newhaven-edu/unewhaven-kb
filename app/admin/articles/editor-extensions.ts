import { Node, mergeAttributes } from "@tiptap/core";
import { Table, TableCell, TableHeader, TableRow, TableView } from "@tiptap/extension-table";
import { articleProse } from "@/components/article-prose";
import { defaultArticleAlertStatus, isArticleAlertStatus } from "@/lib/article-alert";
import { siteArticleImageSrc, validArticleImageSrc } from "@/lib/article-media";
import { articleAccordionSectionsMin, articlePanelsMax, articleTabsMin } from "@/lib/admin/validation";

// Copied pages and "Copy image address" give an uploaded image's full address; store its path, as the server does.
function pastedImageSrc(element: HTMLElement) {
  const src = element.getAttribute("src")?.trim();
  return src ? siteArticleImageSrc(src, typeof window === "undefined" ? null : window.location.origin) : null;
}

export const ArticleImage = Node.create({
  name: "image",
  group: "block",
  atom: true,
  draggable: true,

  addAttributes() {
    return { src: { default: null, parseHTML: pastedImageSrc }, alt: { default: "" } };
  },

  parseHTML() {
    return [{
      tag: "img[src]",
      getAttrs: (element) => validArticleImageSrc(pastedImageSrc(element)) ? null : false,
    }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["img", mergeAttributes(HTMLAttributes, { referrerpolicy: "no-referrer" })];
  },
});

export const ArticleTabs = Node.create({
  name: "articleTabs",
  group: "block",
  content: `articleTab{${articleTabsMin},${articlePanelsMax}}`,
  isolating: true,

  parseHTML() {
    return [{ tag: "section[data-article-tabs]" }];
  },

  renderHTML() {
    return ["section", { "data-article-tabs": "" }, 0];
  },
});

export const ArticleTab = Node.create({
  name: "articleTab",
  content: "block+",
  isolating: true,

  addAttributes() {
    return {
      label: {
        default: "Tab",
        parseHTML: (element) => element.getAttribute("data-label") || "Tab",
        renderHTML: ({ label }) => ({ "data-label": label }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-article-tab]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-article-tab": "" }), 0];
  },
});

export const ArticleAccordion = Node.create({
  name: "articleAccordion",
  group: "block",
  content: `articleAccordionItem{${articleAccordionSectionsMin},${articlePanelsMax}}`,
  isolating: true,

  parseHTML() {
    return [{ tag: "section[data-article-accordion]" }];
  },

  renderHTML() {
    return ["section", { "data-article-accordion": "" }, 0];
  },
});

export const ArticleAccordionItem = Node.create({
  name: "articleAccordionItem",
  content: "block+",
  isolating: true,

  addAttributes() {
    return {
      title: {
        default: "Section",
        parseHTML: (element) => element.getAttribute("data-title") || "Section",
        renderHTML: ({ title }) => ({ "data-title": title }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-article-accordion-item]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-article-accordion-item": "" }), 0];
  },
});

export const ArticleAlertNode = Node.create({
  name: "articleAlert",
  group: "block",
  content: "block+",
  isolating: true,

  addAttributes() {
    return {
      status: {
        default: defaultArticleAlertStatus,
        parseHTML: (element) => {
          const status = element.getAttribute("data-status");
          return isArticleAlertStatus(status) ? status : defaultArticleAlertStatus;
        },
        renderHTML: ({ status }) => ({ "data-status": status }),
      },
      title: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-title") ?? "",
        renderHTML: ({ title }) => ({ "data-title": title }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "aside[data-article-alert]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["aside", mergeAttributes(HTMLAttributes, { "data-article-alert": "" }), 0];
  },
});

// Articles don't support merged cells, so a pasted table's spans are read as single cells and the
// table plugin pads the rows to an even width. The server rejects spans in imported content.
const singleSpan = { default: 1, parseHTML: () => 1 };

/**
 * A table with a header row. Cells hold paragraphs only, so a table can't contain images, lists or
 * another table, and the article renders it as a plain, scrollable HTML table.
 */
const ArticleTable = Table.extend({
  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      // Tab moves between cells but leaves the editor after the last one instead of adding a row,
      // so keyboard users aren't kept in the table.
      Tab: () => this.editor.commands.goToNextCell(),
    };
  },
});

const ArticleTableRow = TableRow;

// Cells hold paragraphs only. In a pasted table, list items, headings, quotes and code blocks become
// paragraphs, and images and horizontal rules are left out, so the table stays whole instead of
// being split around them. Code keeps its lines, as line breaks in the paragraph.
const insideCell = "tableCell//|tableHeader//";
const cellContentRules = [
  { tag: "ul", context: insideCell, skip: true, priority: 60 },
  { tag: "ol", context: insideCell, skip: true, priority: 60 },
  { tag: "blockquote", context: insideCell, skip: true, priority: 60 },
  { tag: "li", context: insideCell, node: "paragraph", priority: 60 },
  { tag: "h1, h2, h3, h4, h5, h6", context: insideCell, node: "paragraph", priority: 60 },
  { tag: "pre", context: insideCell, node: "paragraph", priority: 60 },
  { tag: "img", context: insideCell, ignore: true, priority: 60 },
  { tag: "hr", context: insideCell, ignore: true, priority: 60 },
] as const;

const ArticleTableHeader = TableHeader.extend({
  content: "paragraph+",
  addAttributes() {
    return { ...this.parent?.(), colspan: singleSpan, rowspan: singleSpan };
  },
});

const ArticleTableCell = TableCell.extend({
  content: "paragraph+",
  addAttributes() {
    return { ...this.parent?.(), colspan: singleSpan, rowspan: singleSpan };
  },
  parseHTML() {
    return [...cellContentRules, ...this.parent?.() ?? []];
  },
});

// How far an arrow key scrolls a focused table sideways.
const tableScrollStep = 40;

/**
 * The editor's table: TipTap's own view, whose wrapper scrolls a wide table sideways, made a named
 * group that takes keyboard focus, as the article's table region does, and shows the focus
 * outline. While the wrapper itself has focus, Left and Right scroll it and Home and End go to
 * either end; those keys and the others (except Tab, to move on) stay with it, so the editor
 * doesn't act on them at a cursor somewhere else. Clicking into a cell edits it as before.
 */
export class EditorTableView extends TableView {
  constructor(...args: ConstructorParameters<typeof TableView>) {
    super(...args);
    const wrapper = this.dom;
    wrapper.tabIndex = 0;
    wrapper.setAttribute("role", "group");
    wrapper.setAttribute("aria-label", "Table");
    wrapper.className = "tableWrapper my-5 overflow-x-auto kb-focus";
    wrapper.addEventListener("keydown", (event) => {
      if (event.target !== wrapper || event.key === "Tab") return;
      event.stopPropagation();
      // scrollLeft counts down from 0 in right-to-left text, so "forward" is negative there.
      const forward = getComputedStyle(wrapper).direction === "rtl" ? -1 : 1;
      const left = {
        ArrowLeft: wrapper.scrollLeft - tableScrollStep,
        ArrowRight: wrapper.scrollLeft + tableScrollStep,
        Home: 0,
        End: forward * wrapper.scrollWidth,
      }[event.key];
      if (left === undefined) return;
      event.preventDefault();
      wrapper.scrollLeft = left;
    });
  }
}

/** The table nodes for the editor, styled like the article's table (article-prose.ts). */
export const editorTableExtensions = [
  ArticleTable.configure({ View: EditorTableView, HTMLAttributes: { class: articleProse.table } }),
  ArticleTableRow,
  ArticleTableHeader.configure({ HTMLAttributes: { class: `${articleProse.tableCellSize} ${articleProse.tableHeader}` } }),
  ArticleTableCell.configure({ HTMLAttributes: { class: `${articleProse.tableCellSize} ${articleProse.tableCell}` } }),
];
