import Link from "next/link";
import AudienceBadge from "@/components/AudienceBadge";
import type { ArticleAudience } from "@/lib/article-audience";

// From 56rem, a columns list drops its shared border and dividers, and each row is a card of its own.
const cardGrid =
  "min-[56rem]:grid min-[56rem]:grid-cols-2 min-[56rem]:gap-3 min-[56rem]:divide-y-0 min-[56rem]:overflow-visible min-[56rem]:rounded-none min-[56rem]:border-0";
const cardItem = "min-[56rem]:overflow-hidden min-[56rem]:rounded-2xl min-[56rem]:border min-[56rem]:border-kb-line";

type ArticleRow = {
  slug: string;
  title: string;
  summary: string;
  topicTitle?: string;
  /** Shows "For students" or "For faculty and staff" after the title; nothing for everyone. */
  audience?: ArticleAudience;
};

/**
 * Guides as one column of divided rows: read top to bottom in the order given (A to Z, or
 * search rank), with no uneven card heights. Each row
 * is one link holding the title, with its audience label when it isn't for everyone, the summary
 * and, when given, the topic. The label sits in the heading, so it's heard with the title when
 * moving by headings too. `ordered` makes it a numbered
 * list, for guides meant to be read in turn, such as a getting started page's.
 *
 * `columns` is for a list as wide as the page: from 56rem the rows become cards, two to a row, in
 * order left to right, so a summary's lines stay short enough to read (under about 75 characters)
 * instead of running the width of the screen. Narrower, it's the usual single column of rows.
 */
export default function ArticleList({
  articles,
  heading: Heading = "h2",
  ordered = false,
  columns = false,
  className = "",
}: {
  articles: ArticleRow[];
  heading?: "h2" | "h3";
  ordered?: boolean;
  columns?: boolean;
  className?: string;
}) {
  const List = ordered ? "ol" : "ul";
  const listClass = "divide-y divide-kb-line overflow-hidden rounded-2xl border border-kb-line";
  return (
    <List role="list" className={`${columns ? `${listClass} ${cardGrid}` : listClass} ${className}`}>
      {articles.map(({ slug, title, summary, topicTitle, audience }, index) => (
        <li key={slug} className={columns ? cardItem : undefined}>
          <Link
            href={`/articles/${encodeURIComponent(slug)}`}
            className="group flex h-full items-baseline justify-between gap-x-6 gap-y-1 px-4.75 py-3.5 text-kb-heading no-underline hover:bg-kb-hover focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus max-[33.125rem]:flex-col max-[33.125rem]:px-3.75"
          >
            {/* The list itself tells screen readers each guide's place, so the number is for the eye only. */}
            {ordered && (
              <span aria-hidden="true" className="-me-2.5 grid size-7 flex-none place-items-center self-start rounded-full bg-kb-highlight text-[0.8125rem] font-[700] tabular-nums text-kb-heading max-[33.125rem]:hidden">
                {index + 1}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <Heading className="text-[0.9375rem] leading-snug font-[650] wrap-anywhere underline-offset-4 group-hover:underline">
                {title}
                <AudienceBadge audience={audience} separated className="ms-1 align-[0.0625rem]" />
              </Heading>
              {summary && <p className="mt-0.5 text-sm leading-[1.45] text-kb-muted wrap-anywhere">{summary}</p>}
            </div>
            {topicTitle && (
              <p className="text-[0.8125rem] leading-[1.45] text-kb-muted wrap-anywhere min-[33.125rem]:max-w-[18rem] min-[33.125rem]:flex-none min-[33.125rem]:text-end">
                {topicTitle}
              </p>
            )}
          </Link>
        </li>
      ))}
    </List>
  );
}
