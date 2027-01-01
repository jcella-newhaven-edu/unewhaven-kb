/**
 * An article's running text, one style for the public article (ArticleBody) and the editor's body
 * (app/admin/articles/editor.tsx, through TipTap's HTMLAttributes), so editors see what readers
 * will. Each entry is the class of one element; the editor keeps only what editing needs on top,
 * such as table cell edges and the selected-cell shade.
 *
 * Running text (paragraphs, lists and quotes) is capped at 36rem, about 75 to 80 characters a
 * line, so steps stay easy to follow; tables, code, images, tabs, sections and callouts keep the
 * column's full width.
 */
export const articleProse = {
  /** The body's own text: what every element inherits. */
  body: "text-base leading-relaxed text-foreground",
  paragraph: "mt-2 mb-3 max-w-xl",
  /** Both heading levels: an h2 starts a section, with a line above it; an h3 is smaller. */
  heading: [
    "leading-tight font-bold tracking-tight text-kb-heading",
    "[&:is(h2)]:mt-6.25 [&:is(h2)]:mb-2 [&:is(h2)]:border-t [&:is(h2)]:border-kb-line [&:is(h2)]:pt-6.25 [&:is(h2)]:text-2xl",
    "[&:is(h3)]:mt-6 [&:is(h3)]:mb-2.5 [&:is(h3)]:text-xl",
  ].join(" "),
  bulletList: "my-3 max-w-xl list-disc ps-6 [&>li+li]:mt-1.5",
  /** Numbered steps: each number in a shaded circle at the start of its step. */
  orderedList: [
    "my-3 max-w-xl list-none ps-0",
    "[&>li]:relative [&>li]:mb-2.5 [&>li]:min-h-6.25 [&>li]:ps-8.75 [&>li]:text-foreground",
    "[&>li]:before:absolute [&>li]:before:start-0 [&>li]:before:top-0 [&>li]:before:grid [&>li]:before:h-6.25 [&>li]:before:min-w-6.25",
    "[&>li]:before:place-items-center [&>li]:before:rounded-full [&>li]:before:bg-kb-highlight [&>li]:before:px-1",
    "[&>li]:before:text-xs [&>li]:before:font-bold [&>li]:before:text-kb-heading [&>li]:before:content-[counter(list-item)]",
  ].join(" "),
  listItem: "[&>p:first-child]:mt-0",
  blockquote: "my-4 max-w-xl border-s-3 border-kb-line ps-4",
  rule: "my-6.25 border-kb-line",
  /** A code block's <pre>, without its margin, which the article puts on CodeScroll's frame. */
  codeBlock: "overflow-x-auto rounded-lg bg-kb-panel px-4 py-3.5 text-sm text-kb-heading",
  codeBlockSpacing: "my-4",
  code: "rounded bg-kb-panel px-[0.3em] py-[0.1em]",
  link: "rounded-sm font-semibold text-link underline underline-offset-[0.2em]",
  /**
   * A panel-coloured box in the article, such as a tab set or accordion. It sets --kb-surface, the
   * colour a table's sticky first column is painted with (tableStickyCell), so the column matches it.
   */
  panel: "bg-kb-panel [--kb-surface:var(--kb-panel)]",
  table: "w-full border-collapse text-start wrap-break-word text-md leading-normal [&_p]:my-0 [&_p]:max-w-none [&_p+p]:mt-1.5",
  /** Every cell's padding and least width: on phones the first column is narrower and the others wider. */
  tableCellSize: "min-w-40 px-3 py-2 first:min-w-24 sm:min-w-32 sm:first:min-w-32",
  tableHeader: "text-start align-bottom font-semibold text-kb-heading",
  tableCell: "text-start align-top text-foreground",
  /**
   * The public table's sticky first body cell: opaque, so columns scroll under it, in the colour
   * of the box the table is in: --kb-surface, set by a tab set, accordion or callout, or else the
   * page's background.
   */
  tableStickyCell: "first:bg-(--kb-surface,var(--background))",
} as const;
