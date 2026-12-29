import { Children } from "react";
import type { JSONContent } from "@tiptap/core";
import { renderJSONContentToReactElement } from "@tiptap/static-renderer/json/react";
import { Accordion, Tabs } from "@heroui/react";
import { defaultArticleAlertStatus, isArticleAlertStatus } from "@/lib/article-alert";
import { validArticleImageSrc } from "@/lib/article-media";
import ArticleAlert from "./ArticleAlert";
import CodeScroll from "./CodeScroll";
import TableScroll from "./TableScroll";

type ArticleMark = NonNullable<JSONContent["marks"]>[number];
type RendererOptions = Parameters<typeof renderJSONContentToReactElement<ArticleMark, JSONContent>>[0];

export type ArticleHeading = { id: string; title: string; level: 2 | 3 };

function safeHref(value: unknown) {
  if (typeof value !== "string") return undefined;
  const href = value.trim();
  return /^(https?:\/\/|mailto:|#|\/(?![/\\]))/i.test(href) ? href : undefined;
}

/**
 * Whether a link's text is its own address, such as "portal.example.com" linking to
 * https://portal.example.com/. A printed page shows each web link's address after its text
 * (globals.css), which these would only repeat.
 */
function showsOwnAddress(href: string, text: unknown) {
  if (typeof text !== "string" || !text.trim()) return false;
  const bare = (value: string) => value.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/$/, "");
  return bare(text) === bare(href);
}

function linkHref(node: JSONContent | undefined): unknown {
  return node?.type === "text" ? node.marks?.find((mark) => mark.type === "link")?.attrs?.href : undefined;
}

/**
 * A link whose text changes style partway, such as "**Sign in** here", is several text nodes, each
 * rendered as its own <a>. Marks all but the last, so the printed address follows the whole link.
 */
function markContinuedLinks(content: JSONContent[]) {
  content.forEach((child, index) => {
    const href = linkHref(child);
    if (typeof href !== "string" || href !== linkHref(content[index + 1])) return;
    child.marks = child.marks?.map((mark) => mark.type === "link" ? { ...mark, attrs: { ...mark.attrs, continues: true } } : mark);
  });
}

const tableCell = [
  // On phones the sticky column is narrower and the others wider, so rows need fewer lines.
  "min-w-40 px-3 py-2 first:min-w-24 sm:min-w-32 sm:first:min-w-32",
  "first:sticky first:start-0 first:z-(--kb-z-raised)",
  // Once scrolled, a line and a shadow on its end edge, as the next column's border scrolls away.
  "group-data-[before]/table:first:shadow-[inset_-1px_0_var(--kb-line),0.375rem_0_0.5rem_-0.25rem_color-mix(in_srgb,var(--kb-heading)_22%,transparent)]",
  "rtl:group-data-[before]/table:first:shadow-[inset_1px_0_var(--kb-line),-0.375rem_0_0.5rem_-0.25rem_color-mix(in_srgb,var(--kb-heading)_22%,transparent)]",
].join(" ");

// An article tab: HeroUI's muted label (--muted is the site's grey, 5.82:1 on the panel), shaded
// and bold when selected, 44px tall on phones and touch screens. The focus outline sits inside
// the tab, in place of HeroUI's ring, which the strip's scrolling box would cut off.
const articleTab = [
  "h-10 w-auto flex-none rounded-lg px-3.5 whitespace-nowrap [overflow-wrap:normal] touch:h-11",
  "hover:bg-kb-hover hover:text-kb-heading hover:opacity-100",
  "data-[selected=true]:bg-kb-highlight data-[selected=true]:font-bold data-[selected=true]:text-kb-heading",
  "kb-focus-inset data-[focus-visible=true]:ring-0",
].join(" ");

/**
 * A label that keeps its width when it turns bold: an invisible bold copy under it sets the width,
 * so selecting a tab doesn't nudge the tabs after it. The copy is hidden from screen readers too.
 */
function BoldSafeLabel({ children }: { children: string }) {
  return (
    <span className="grid">
      <span className="col-start-1 row-start-1">{children}</span>
      <span aria-hidden="true" className="invisible col-start-1 row-start-1 font-bold">{children}</span>
    </span>
  );
}

const nodeMapping = {
  doc: ({ children }) => <>{children}</>,
  text: ({ node }) => node.text ?? null,
  // Running text (paragraphs, lists and quotes) is capped at 36rem, about 75 to 80 characters a
  // line, so steps stay easy to follow; tables, code, images, tabs, sections and callouts keep the
  // column's full width.
  paragraph: ({ children }) => <p className="mt-2 mb-3 max-w-xl">{children}</p>,
  heading: ({ node, children }) => {
    const Heading = node.attrs?.level === 2 ? "h2" : "h3";
    const spacing = Heading === "h2"
      ? "mt-[1.5625rem] mb-2 border-t border-kb-line pt-[1.5625rem] text-2xl"
      : "mt-6 mb-2.5 text-xl";
    return (
      <Heading id={node.attrs?.id} className={`${spacing} leading-tight font-bold tracking-[-0.035em] text-kb-heading`}>
        {children}
      </Heading>
    );
  },
  bulletList: ({ children }) => <ul className="my-3 max-w-xl list-disc ps-6 [&>li+li]:mt-1.5">{children}</ul>,
  orderedList: ({ node, children }) => {
    const value = node.attrs?.start;
    const start = typeof value === "number" && Number.isInteger(value) ? value : 1;
    return <ol start={start} role="list" className="my-3 max-w-xl list-none ps-0">{children}</ol>;
  },
  listItem: ({ parent, children }) => (
    <li
      className={parent?.type === "orderedList"
        ? "relative mb-2.5 min-h-[1.5625rem] ps-[2.1875rem] text-foreground before:absolute before:start-0 before:top-0 before:grid before:h-[1.5625rem] before:min-w-[1.5625rem] before:place-items-center before:rounded-full before:bg-kb-highlight before:px-[0.2rem] before:text-xs before:font-bold before:text-kb-heading before:content-[counter(list-item)] [&>p:first-child]:mt-0"
        : "[&>p:first-child]:mt-0"}
    >
      {children}
    </li>
  ),
  // Long lines scroll sideways, in a region that takes keyboard focus and shades a cut-off end (CodeScroll).
  codeBlock: ({ node, children }) => {
    const language = typeof node.attrs?.language === "string" && /^[\w+-]{1,40}$/.test(node.attrs.language)
      ? node.attrs.language
      : undefined;
    return <CodeScroll label={language ? `Code example (${language})` : "Code example"}>{children}</CodeScroll>;
  },
  blockquote: ({ children }) => <blockquote className="my-4 max-w-xl border-s-3 border-kb-line ps-4">{children}</blockquote>,
  hardBreak: () => <br />,
  horizontalRule: () => <hr className="my-[1.5625rem] border-kb-line" />,
  image: ({ node }) => {
    const { src, alt } = node.attrs ?? {};
    if (!validArticleImageSrc(src)) return null;
    // Images can come from editor-selected HTTPS hosts or the protected local media route.
    // Articles don't store image sizes, so the page can't reserve the exact space. max-width and
    // height: auto scale an image down without distorting it, and loading="lazy" loads it before
    // it scrolls into view, so it takes its space below what the visitor is reading.
    // eslint-disable-next-line @next/next/no-img-element
    return <img className="my-5 block h-auto max-w-full rounded-xl" src={src} alt={typeof alt === "string" ? alt : ""} loading="lazy" decoding="async" referrerPolicy="no-referrer" />;
  },
  articleTabs: ({ node, children }) => {
    if (!node.content?.length) return null;
    const panels = Children.toArray(children);
    const tabs = node.content.map((tab, index) => ({
      id: `tab-${index}`,
      label: typeof tab.attrs?.label === "string" ? tab.attrs.label : `Tab ${index + 1}`,
    }));
    // prepareArticleBody names each tab set after the heading before it.
    const label = typeof node.attrs?.accessibleLabel === "string" && node.attrs.accessibleLabel.trim()
      ? node.attrs.accessibleLabel
      : "Article tabs";
    // HeroUI's flat (secondary) tabs, with a line under the strip, but without its sliding
    // indicator: the selected tab is marked by a shaded background and bold text only, like the
    // site's other selected items, never by a bar under it.
    return (
      <Tabs className="my-6 min-w-0 rounded-xl border border-kb-line bg-kb-panel" variant="secondary" defaultSelectedKey={tabs[0].id}>
        <Tabs.ListContainer className="border-kb-line px-1.5 print:hidden">
          {/* Labels keep to one line; a strip wider than the column scrolls sideways (HeroUI's
              ScrollShadow, with its arrows). */}
          <Tabs.List aria-label={label} className="gap-1 py-1.5">
            {tabs.map(({ id, label }) => (
              <Tabs.Tab id={id} key={id} className={articleTab}>
                <BoldSafeLabel>{label}</BoldSafeLabel>
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs.ListContainer>
        {/* Every panel stays in the page, so a printed article shows them all, one after another
            under their labels (globals.css). On screen the unselected ones are inert and hidden,
            so they're out of view, out of the tab order and hidden from screen readers. */}
        {tabs.map(({ id, label }, index) => (
          <Tabs.Panel id={id} key={id} shouldForceMount className="px-4 py-3 kb-focus-inset data-[inert]:hidden">
            {/* Only on paper, where the tab list isn't, to say which panel is which. */}
            <p className="mb-2 hidden text-lg leading-snug font-bold text-kb-heading print:block">{label}</p>
            {panels[index]}
          </Tabs.Panel>
        ))}
      </Tabs>
    );
  },
  articleTab: ({ children }) => <>{children}</>,
  // Wide tables scroll sideways inside a named region that takes keyboard focus, like code blocks,
  // with the first column kept in view and the edges shaded while columns are hidden (TableScroll).
  // Saved tables always start with a header row, which becomes the <thead>.
  table: ({ node, children }) => {
    const rows = Children.toArray(children);
    if (!rows.length) return null;
    const hasHeader = node.content?.[0]?.content?.every((cell) => cell.type === "tableHeader") ?? false;
    const label = typeof node.attrs?.accessibleLabel === "string" && node.attrs.accessibleLabel.trim()
      ? node.attrs.accessibleLabel
      : "Table";
    return (
      <TableScroll label={label}>
        <table className="w-full border-collapse text-start wrap-break-word text-md leading-normal [&_p]:my-0 [&_p]:max-w-none [&_p+p]:mt-1.5">
          {hasHeader && <thead className="bg-kb-panel text-kb-heading">{rows[0]}</thead>}
          <tbody>{hasHeader ? rows.slice(1) : rows}</tbody>
        </table>
      </TableScroll>
    );
  },
  tableRow: ({ children }) => <tr className="border-b border-kb-line last:border-b-0">{children}</tr>,
  // The first cell of each row sticks to the start edge with an opaque background, so columns
  // scroll under it.
  tableHeader: ({ children }) => (
    <th scope="col" className={`${tableCell} text-start align-bottom font-semibold first:bg-kb-panel [&+th]:border-s [&+th]:border-kb-line`}>{children}</th>
  ),
  tableCell: ({ children }) => (
    <td className={`${tableCell} align-top text-foreground first:bg-background [&+td]:border-s [&+td]:border-kb-line`}>{children}</td>
  ),
  articleAccordion: ({ node, children }) => {
    if (!node.content?.length) return null;
    const panels = Children.toArray(children);
    // A closed section's content stays in the page, hidden until opened or found by the browser's
    // find, so a printed article shows every section open (globals.css).
    return (
      <Accordion allowsMultipleExpanded className="my-6 min-w-0 overflow-hidden rounded-xl border border-kb-line bg-kb-panel">
        {node.content.map((section, index) => {
          const title = typeof section.attrs?.title === "string" && section.attrs.title.trim()
            ? section.attrs.title
            : `Section ${index + 1}`;
          return (
            <Accordion.Item key={index}>
              <Accordion.Heading>
                <Accordion.Trigger className="min-w-0 gap-3 px-4 py-3.5 text-base font-semibold text-kb-heading wrap-anywhere hover:bg-kb-hover">
                  <span className="min-w-0">{title}</span>
                  <Accordion.Indicator className="print:hidden" />
                </Accordion.Trigger>
              </Accordion.Heading>
              <Accordion.Panel>
                <Accordion.Body className="text-base leading-relaxed text-foreground">
                  {panels[index]}
                </Accordion.Body>
              </Accordion.Panel>
            </Accordion.Item>
          );
        })}
      </Accordion>
    );
  },
  articleAccordionItem: ({ children }) => <>{children}</>,
  articleAlert: ({ node, children }) => {
    const { status, title } = node.attrs ?? {};
    return (
      <ArticleAlert
        status={isArticleAlertStatus(status) ? status : defaultArticleAlertStatus}
        title={typeof title === "string" ? title : undefined}
      >
        {children}
      </ArticleAlert>
    );
  },
} satisfies RendererOptions["nodeMapping"];

const markMapping = {
  bold: ({ children }) => <strong>{children}</strong>,
  italic: ({ children }) => <em>{children}</em>,
  underline: ({ children }) => <u>{children}</u>,
  strike: ({ children }) => <s>{children}</s>,
  code: ({ children }) => <code className="rounded bg-kb-panel px-[0.3em] py-[0.1em]">{children}</code>,
  link: ({ mark, node, children }) => {
    const href = safeHref(mark.attrs?.href);
    if (!href) return <>{children}</>;
    // Each text node is rendered on its own, so node.text is this <a>'s text.
    const printsAddress = !mark.attrs?.continues && !showsOwnAddress(href, node?.text);
    return (
      <a
        href={href}
        data-no-print-address={!printsAddress || undefined}
        className="rounded-sm font-semibold text-link underline underline-offset-[0.2em] kb-focus"
      >
        {children}
      </a>
    );
  },
} satisfies RendererOptions["markMapping"];

const renderArticle = renderJSONContentToReactElement<ArticleMark, JSONContent>({ nodeMapping, markMapping });

function plainText(node: JSONContent): string {
  if (node.type === "hardBreak") return " ";
  return node.text ?? node.content?.map(plainText).join("") ?? "";
}

function headingId(title: string, ids: Set<string>, prefix: string) {
  const slug = title.normalize("NFKD").toLowerCase()
    .replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
  const base = `${prefix}-${slug || "heading"}`;
  let id = base;
  for (let suffix = 2; ids.has(id); suffix += 1) id = `${base}-${suffix}`;
  ids.add(id);
  return id;
}

/**
 * Prepare a renderable document and use its heading IDs for both outlines. Each tab set and table
 * gets an accessible name from the heading before it, such as "Install the app tabs" or "Install
 * the app table", or "Article tabs 1" and "Article table 1" when no heading comes before it, so
 * screen reader users can tell them apart.
 */
export function prepareArticleBody(body: JSONContent, headingPrefix = "section") {
  const headings: ArticleHeading[] = [];
  const ids = new Set<string>();
  const regionLabels = new Set<string>();
  const unnamed = { tabs: 0, table: 0 };
  let previousHeading = "";
  let hasContent = false;

  function regionLabel(kind: keyof typeof unnamed) {
    if (!previousHeading) unnamed[kind] += 1;
    const base = previousHeading ? `${previousHeading} ${kind}` : `Article ${kind} ${unnamed[kind]}`;
    let label = base;
    for (let suffix = 2; regionLabels.has(label); suffix += 1) label = `${base} ${suffix}`;
    regionLabels.add(label);
    return label;
  }

  function prepare(node: JSONContent, inPanel = false): JSONContent | undefined {
    if (typeof node?.type !== "string" || !Object.hasOwn(nodeMapping, node.type)) return;
    const text = typeof node.text === "string" ? node.text : undefined;
    const hasPanels = node.type === "articleTabs" || node.type === "articleAccordion";
    // Named before its panels are prepared, so a heading inside a tab doesn't name its own set.
    const accessibleLabel = !node.content?.length ? undefined
      : node.type === "articleTabs" ? regionLabel("tabs")
        : node.type === "table" ? regionLabel("table") : undefined;
    if ((node.type === "text" && text?.trim()) || (node.type === "image" && validArticleImageSrc(node.attrs?.src))
      || ((hasPanels || node.type === "articleAlert") && node.content?.length)) hasContent = true;
    const content = Array.isArray(node.content)
      ? node.content.map((child) => {
        // A heading inside a tab or accordion section only names tab sets in that same panel.
        const outerHeading = previousHeading;
        const preparedChild = prepare(child, inPanel || hasPanels);
        if (hasPanels) previousHeading = outerHeading;
        return preparedChild;
      }).filter((child) => child !== undefined)
      : undefined;
    if (content) markContinuedLinks(content);
    const marks = Array.isArray(node.marks)
      ? node.marks.filter((mark) => typeof mark?.type === "string" && Object.hasOwn(markMapping, mark.type))
      : undefined;
    const prepared = { ...node, text, content, marks };
    if (accessibleLabel) prepared.attrs = { ...node.attrs, accessibleLabel };
    if (node.type === "heading") {
      const title = plainText(prepared).replace(/\s+/g, " ").trim();
      if (title) previousHeading = title;
      if (title && !inPanel) {
        const level = node.attrs?.level === 2 ? 2 : 3;
        const id = headingId(title, ids, headingPrefix);
        headings.push({ id, title, level });
        prepared.attrs = { ...node.attrs, id };
      }
    }
    return prepared;
  }

  const content = prepare(body);
  if (!content || !hasContent) return { content: { type: "doc", content: [] }, headings: [] };
  const sections = headings.filter((heading) => heading.level === 2);
  return { content, headings: sections.length ? sections : headings };
}

/** Render the prepared Tiptap document without loading an editor. */
export default function ArticleBody({ body }: { body: JSONContent }) {
  return renderArticle({ content: body });
}
