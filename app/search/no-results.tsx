import Link from "next/link";
import { Suspense } from "react";
import NeedMoreHelp from "@/components/NeedMoreHelp";
import { errorPageStyles } from "../error-styles";
import NotFoundSuggestions from "../not-found-suggestions";
import { SearchResultsLink } from "./search-focus";

/**
 * What a search that finds nothing shows under its heading: ways to search again, links to browse,
 * recently updated articles, in the results' own style, and how to reach the Help Desk. The
 * suggestions are optional, so the rest still shows when they can't be loaded. A search narrowed
 * by the Audience filter, or by the audience its words name, offers the same search for every
 * audience first, at `allAudiencesHref`. For a search that only its topic empties, see
 * NoResultsInTopic.
 */
export default function NoResults({ allAudiencesHref }: { allAudiencesHref?: string }) {
  return (
    <div className="max-w-[50.625rem]">
      <p className="mt-2 max-w-[40rem] text-[0.9375rem] leading-[1.55] text-kb-muted">
        Check the spelling, try fewer or more general words, or describe what you’re trying to do
        instead of pasting an error message.
      </p>
      <div className="mt-5 flex flex-wrap gap-3">
        {/* Another search, so its result count takes focus, as after the search form. */}
        {allAudiencesHref && <SearchResultsLink href={allAudiencesHref} className={errorPageStyles.secondary}>Search all audiences</SearchResultsLink>}
        <Link href="/topics" className={errorPageStyles.secondary}>Browse topics</Link>
        {/* For a guide whose name someone half remembers but didn't search for in the same words. */}
        <Link href="/articles" className={errorPageStyles.secondary}>See all guides</Link>
      </div>
      <Suspense>
        <NotFoundSuggestions className="mt-10 border-t border-kb-line pt-8" />
      </Suspense>
      {/* No copy button: a link to an empty search wouldn't tell the Help Desk anything. */}
      <NeedMoreHelp showCopyLink={false} className="mt-10" />
    </div>
  );
}

/**
 * What a search shows when its words match guides, but none in the chosen topic: no advice about
 * spelling or other words, which were fine, and no unrelated suggestions, only that the other
 * topics have matches and the ways to see them. `otherTopicsCount` is the All topics count, with
 * the same Audience choice.
 */
export function NoResultsInTopic({ topicTitle, otherTopicsCount, allTopicsHref, allAudiencesHref }: {
  topicTitle: string;
  otherTopicsCount: number;
  allTopicsHref: string;
  allAudiencesHref?: string;
}) {
  const articles = `${otherTopicsCount} ${otherTopicsCount === 1 ? "article" : "articles"}`;
  return (
    <div>
      <p className="mt-2 max-w-[75ch] text-[0.9375rem] leading-[1.55] text-kb-muted">
        Nothing in {topicTitle} matches your search, but {articles} in other topics {otherTopicsCount === 1 ? "does" : "do"}.
      </p>
      <div className="mt-5 flex flex-wrap gap-3">
        {/* Another search, so its result count takes focus, as after the search form. */}
        <SearchResultsLink href={allTopicsHref} className={errorPageStyles.primary}>Search all topics</SearchResultsLink>
        {allAudiencesHref && <SearchResultsLink href={allAudiencesHref} className={errorPageStyles.secondary}>Search all audiences</SearchResultsLink>}
        <Link href="/topics" className={errorPageStyles.secondary}>Browse topics</Link>
      </div>
    </div>
  );
}
