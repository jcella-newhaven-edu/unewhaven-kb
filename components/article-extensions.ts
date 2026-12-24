import { Node, mergeAttributes } from "@tiptap/core";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { defaultArticleAlertStatus, isArticleAlertStatus } from "@/lib/article-alert";
import { siteArticleImageSrc, validArticleImageSrc } from "@/lib/article-media";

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
  content: "articleTab{2,8}",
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
  content: "articleAccordionItem{1,8}",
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

export const ArticleAlert = Node.create({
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
export const ArticleTable = Table.extend({
  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      // Tab moves between cells but leaves the editor after the last one instead of adding a row,
      // so keyboard users aren't kept in the table.
      Tab: () => this.editor.commands.goToNextCell(),
    };
  },
});

export const ArticleTableRow = TableRow;

// Cells hold paragraphs only. In a pasted table, list items become paragraphs and images are left
// out, so the table stays whole instead of being split around them.
const insideCell = "tableCell//|tableHeader//";
const cellContentRules = [
  { tag: "ul", context: insideCell, skip: true, priority: 60 },
  { tag: "ol", context: insideCell, skip: true, priority: 60 },
  { tag: "li", context: insideCell, node: "paragraph", priority: 60 },
  { tag: "img", context: insideCell, ignore: true, priority: 60 },
] as const;

export const ArticleTableHeader = TableHeader.extend({
  content: "paragraph+",
  addAttributes() {
    return { ...this.parent?.(), colspan: singleSpan, rowspan: singleSpan };
  },
});

export const ArticleTableCell = TableCell.extend({
  content: "paragraph+",
  addAttributes() {
    return { ...this.parent?.(), colspan: singleSpan, rowspan: singleSpan };
  },
  parseHTML() {
    return [...cellContentRules, ...this.parent?.() ?? []];
  },
});

export const articleTableExtensions = [ArticleTable, ArticleTableRow, ArticleTableHeader, ArticleTableCell];
