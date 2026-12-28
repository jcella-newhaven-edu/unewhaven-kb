import Link from "next/link";
import AudienceBadge from "@/components/AudienceBadge";
import type { ArticleAudience } from "@/lib/article-audience";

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
 */
export default function ArticleList({
  articles,
  heading: Heading = "h2",
  ordered = false,
  className = "",
}: {
  articles: ArticleRow[];
  heading?: "h2" | "h3";
  ordered?: boolean;
  className?: string;
}) {
  const List = ordered ? "ol" : "ul";
  return (
    <List role="list" className={`divide-y divide-kb-line overflow-hidden rounded-2xl border border-kb-line ${className}`}>
      {articles.map(({ slug, title, summary, topicTitle, audience }, index) => (
        <li key={slug}>
          <Link
            href={`/articles/${encodeURIComponent(slug)}`}
            className="group flex items-baseline justify-between gap-x-6 gap-y-1 px-4.75 py-3.5 text-kb-heading no-underline hover:bg-kb-hover focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus max-[33.125rem]:flex-col max-[33.125rem]:px-3.75"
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
