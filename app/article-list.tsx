import Link from "next/link";
import { shortDate } from "@/lib/date-format";

type ArticleRow = {
  slug: string;
  title: string;
  summary: string;
  updated?: Date;
  topicTitle?: string;
};

/**
 * Guides as one column of divided rows, like the home page's "Recently updated" list: read top
 * to bottom in the order given (A to Z, or search rank), with no uneven card heights. Each row
 * is one link holding the title, summary and, when given, the topic and update date.
 */
export default function ArticleList({
  articles,
  heading: Heading = "h2",
  className = "",
}: {
  articles: ArticleRow[];
  heading?: "h2" | "h3";
  className?: string;
}) {
  return (
    <ul role="list" className={`divide-y divide-kb-line overflow-hidden rounded-2xl border border-kb-line ${className}`}>
      {articles.map(({ slug, title, summary, updated, topicTitle }) => (
        <li key={slug}>
          <Link
            href={`/articles/${encodeURIComponent(slug)}`}
            className="group flex items-baseline justify-between gap-x-6 gap-y-1 px-4.75 py-3.5 text-kb-heading no-underline hover:bg-kb-hover focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus max-[33.125rem]:flex-col max-[33.125rem]:px-3.75"
          >
            <div className="min-w-0 flex-1">
              <Heading className="text-[0.9375rem] leading-snug font-[650] wrap-anywhere underline-offset-4 group-hover:underline">
                {title}
              </Heading>
              {summary && <p className="mt-0.5 text-sm leading-[1.45] text-kb-muted wrap-anywhere">{summary}</p>}
            </div>
            {(topicTitle || updated) && (
              <p className="text-[0.8125rem] leading-[1.45] text-kb-muted wrap-anywhere min-[33.125rem]:max-w-[18rem] min-[33.125rem]:flex-none min-[33.125rem]:text-end">
                {topicTitle}
                {topicTitle && updated && <span aria-hidden="true"> · </span>}
                {updated && (
                  <span className="whitespace-nowrap">
                    Updated <time dateTime={updated.toISOString()}>{shortDate.format(updated)}</time>
                  </span>
                )}
              </p>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
}
