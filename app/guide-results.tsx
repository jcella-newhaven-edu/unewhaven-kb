import Link from "next/link";
import AudienceChip from "@/components/AudienceChip";
import Highlighted from "@/components/Highlighted";
import TopicIcon from "@/components/TopicIcon";
import { guideHref } from "@/lib/browse-links";
import type { ArticleAudience } from "@/lib/article-audience";
import { browseFocus } from "./browse-styles";

export type GuideResult = {
  slug: string;
  title: string;
  summary: string;
  topicTitle?: string;
  /** The topic's icon name (lib/topic-icons.ts); the default icon when left out. */
  topicIcon?: string;
  audience?: ArticleAudience;
};

/**
 * Guides as search results, in the Topics page's style: no box around them, thin lines between
 * them, each with its topic's icon and name, the title as a blue link with the audience label
 * after it, and the summary under it. Used by the results page and by the suggestions under a
 * search that finds nothing (and on the not-found page).
 *
 * The title is the heading (h3 under the result count's h2), so moving by headings reads each
 * title with its label: "Wi-Fi setup, For students". The topic line comes after it in the page, so
 * it's read after the title, and shows above it. `query` marks the summary's words that match the
 * search (components/Highlighted.tsx). Summaries stop at about 75 characters a line.
 *
 * Titles are 44px tall to tap on phones and touch screens: an inline link's padding widens what
 * can be tapped without moving the lines.
 */
export default function GuideResults({
  guides,
  query = "",
  heading: Heading = "h3",
  className = "",
}: {
  guides: readonly GuideResult[];
  query?: string;
  heading?: "h2" | "h3";
  className?: string;
}) {
  return (
    <ul role="list" className={`divide-y divide-kb-line ${className}`}>
      {guides.map(({ slug, title, summary, topicTitle, topicIcon, audience }) => (
        <li key={slug} className="flex flex-col py-4.5 first:pt-0 last:pb-0">
          <Heading className="max-w-[75ch] text-[1.0625rem] leading-[1.4] font-[620] text-pretty wrap-anywhere">
            <Link
              href={guideHref(slug)}
              className={`rounded-sm text-link underline-offset-4 hover:underline max-[64rem]:py-3 pointer-coarse:py-3 ${browseFocus}`}
            >
              {title}
              <AudienceChip audience={audience} separated className="ms-1 align-[0.0625rem]" />
            </Link>
          </Heading>
          {topicTitle && (
            <p className="order-first mb-1 flex min-w-0 items-center gap-1.5 text-[0.8125rem] leading-[1.4] text-kb-muted">
              <TopicIcon icon={topicIcon} className="size-4 flex-none text-link" />
              <span className="min-w-0 wrap-anywhere">{topicTitle}</span>
            </p>
          )}
          {summary && (
            <p className="mt-1 max-w-[75ch] text-[0.9375rem] leading-[1.55] text-kb-muted wrap-anywhere">
              <Highlighted text={summary} query={query} />
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}
