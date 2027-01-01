import type { Metadata } from "next";
import { Suspense } from "react";
import { Button, SearchField } from "@heroui/react";
import PageBreadcrumbs from "@/components/PageBreadcrumbs";
import { guideCount } from "@/lib/browse-links";
import { audienceFilterPhrase, parseChosenAudienceFilter, type AudienceFilter } from "@/lib/article-audience";
import { FULL_SEARCH_RESULT_LIMIT, normalizeSearchQuery } from "@/lib/data/search";
import { searchWithFilters } from "@/lib/data/search-page";
import { audienceSearchNotice } from "@/lib/search-audience";
import { activeFilterCount, audienceChoiceHref, parseTopicParam, topicChoiceHref } from "@/lib/search-facets";
import { browseStyles as styles, clearButtonTouch } from "../browse-styles";
import BrowseSidebarLayout from "../browse-sidebar";
import GuideResults from "../guide-results";
import NoResults, { NoResultsInTopic } from "./no-results";
import { FiltersDisclosure, RefineColumn, type RefineProps } from "./refine-results";
import { ResultsHeading, SearchFormElement, SearchResultsLink } from "./search-focus";

// Not indexed: the heading quotes whatever ?q= holds, so a link to any search could otherwise put
// its text in search engines under the site's name. Followed, so the guides it links to still count.
// robots.txt leaves /search crawlable on purpose, or crawlers couldn't see this.
export const metadata: Metadata = { title: "Search", robots: { index: false, follow: true } };

// 44 pixels tall on phones and touch screens, where it is a target of its own at the end of its line.
const audienceLink = `rounded-sm font-bold text-link underline underline-offset-4 touch:inline-flex touch:min-h-11 touch:items-center kb-focus`;
const note = "mt-1.5 max-w-[75ch] text-sm leading-normal text-kb-muted";

// The search text as it is searched. A typed or shared link skips the form's server action, so the
// page normalizes it again and never quotes or fills the box with text that wasn't searched.
async function searchedQuery(searchParams: PageProps<"/search">["searchParams"]) {
  const { q } = await searchParams;
  return normalizeSearchQuery((Array.isArray(q) ? q[0] : q) ?? "");
}

/**
 * The Audience filter from ?audience=: All, Students or Faculty and staff, or null when the address
 * names none (or one this doesn't know). With none, the search may pick an audience from its words;
 * ?audience=all, from "Search all audiences", searches every audience and picks none.
 */
async function searchedAudience(searchParams: PageProps<"/search">["searchParams"]): Promise<AudienceFilter | null> {
  return parseChosenAudienceFilter((await searchParams).audience);
}

/** The Topic filter's ?topic= value, or null; a topic that doesn't exist is every topic (lib/data/search-page.ts). */
async function searchedTopic(searchParams: PageProps<"/search">["searchParams"]) {
  return parseTopicParam((await searchParams).topic);
}

// searchParams is read inside <Suspense> so the page shell is prerendered and results stream in.
async function Results({ searchParams }: Pick<PageProps<"/search">, "searchParams">) {
  const [query, chosen, topicParam] = await Promise.all([searchedQuery(searchParams), searchedAudience(searchParams), searchedTopic(searchParams)]);

  if (!query) {
    return <p className={styles.status}>Type a word or two above to search every guide.</p>;
  }

  const found = await searchWithFilters(query, chosen, topicParam);
  const { shown, hasMore, inferredAudience, taggedLeftOut, otherLeftOut, topic } = found;
  // "for students" after "guides", so the count says the list is narrowed by the filter, and
  // "in Wi-Fi and network" when it's narrowed to a topic.
  const phrase = audienceFilterPhrase(chosen ?? "all");
  const forWhom = `${phrase ? ` ${phrase}` : ""}${topic ? ` in ${topic.title}` : ""}`;
  // Keyed by the filters as well, so changing only a filter is a new search that takes focus.
  const key = `${chosen ?? "none"}:${topic?.slug ?? ""}:${query}`;
  // Why one audience's guides come first, or what it left out, from what was actually listed.
  const noticeText = inferredAudience && audienceSearchNotice({ audience: inferredAudience, shown, taggedLeftOut, otherLeftOut });
  const narrowed = (chosen !== null && chosen !== "all") || Boolean(noticeText);
  // The same search in every topic, keeping the Audience filter in the address.
  const allTopicsHref = topicChoiceHref(query, chosen, null);
  // The same search for every audience, in the same topic.
  const everyAudienceHref = audienceChoiceHref(query, "all", topic?.slug ?? null);
  // Read after the count when the count takes focus, and announced when it appears.
  const notice = noticeText && (
    <p id="search-audience-notice" role="status" className={note}>
      {noticeText}
      {/* No results offer "Search all audiences" below, with the other ways to search again. */}
      {shown.length > 0 && (
        <>
          {" "}
          <SearchResultsLink href={everyAudienceHref} className={audienceLink}>Search all audiences</SearchResultsLink>
        </>
      )}
    </p>
  );
  const describedBy = notice ? "search-audience-notice" : undefined;

  // Nothing for this search in any topic: no choices to offer, only the ways to search again.
  if (found.allTopicsCount === 0) {
    return (
      <>
        <ResultsHeading key={key} describedBy={describedBy} className={`mt-8 max-w-3xl rounded-sm text-2xl leading-tight font-extrabold tracking-tighter text-kb-heading wrap-anywhere kb-focus`}>
          No guides{forWhom} match “{query}”
        </ResultsHeading>
        {notice}
        {/* In every topic: the topic didn't empty the list. */}
        <NoResults allAudiencesHref={narrowed ? audienceChoiceHref(query, "all", null) : undefined} />
      </>
    );
  }

  const refine: RefineProps = {
    // The chosen one links to this page's own address, as its aria-current says, even when the
    // search's words chose it: ?audience= for that group would be another search, with no tiers.
    audiences: found.audienceFacets.map((facet) => ({
      ...facet,
      href: facet.value === found.audience
        ? topicChoiceHref(query, chosen, topic?.slug ?? null)
        : audienceChoiceHref(query, facet.value, topic?.slug ?? null),
    })),
    selectedAudience: found.audience,
    topics: [
      { slug: null, title: "All topics", icon: null, count: found.allTopicsCount, href: allTopicsHref },
      ...found.topicFacets.map((facet) => ({ ...facet, href: topicChoiceHref(query, chosen, facet.slug) })),
    ],
    selectedTopic: topic?.slug ?? null,
    countsCapped: found.countsCapped,
    cappedNote: `Counts are of the first ${FULL_SEARCH_RESULT_LIMIT} matches.`,
  };
  const audienceLabel = found.audienceFacets.find((facet) => facet.value === found.audience)?.label ?? "All";
  const filterSummary = `${found.audience === "all" ? "All audiences" : audienceLabel}, ${topic ? topic.title : "all topics"}`;

  return (
    <BrowseSidebarLayout
      className="mt-8 max-tablet:mt-6"
      rail={<RefineColumn {...refine} />}
      picker={<FiltersDisclosure {...refine} activeCount={activeFilterCount(found.audience, topic?.slug ?? null)} summary={filterSummary} />}
    >
      <ResultsHeading key={key} describedBy={describedBy} className={`max-w-[75ch] rounded-sm text-base leading-snug font-bold text-kb-heading wrap-anywhere kb-focus`}>
        {shown.length === 0
          ? `No guides${forWhom} match “${query}”`
          : hasMore
            ? `Showing the first ${FULL_SEARCH_RESULT_LIMIT} matches${forWhom} for “${query}”.`
            : `${guideCount(shown.length)}${forWhom} ${shown.length === 1 ? "matches" : "match"} “${query}”`}
      </ResultsHeading>
      {chosen !== null && chosen !== "all" && (
        <p className={note}>
          Guides for everyone are included.{" "}
          <SearchResultsLink href={everyAudienceHref} className={audienceLink}>Show all audiences</SearchResultsLink>
        </p>
      )}
      {notice}
      {shown.length > 0 ? (
        // h3: the titles sit under the result count's h2.
        <GuideResults guides={shown} query={query} className="mt-6" />
      ) : (
        // Nothing listed here only when a topic is chosen: in every topic, what's listed is what the
        // All topics count counts, and a search with none of those returned above. So the same search
        // in every topic found guides, and only the topic emptied the list.
        topic && (
          <NoResultsInTopic
            topicTitle={topic.title}
            otherTopicsCount={found.allTopicsCount}
            allTopicsHref={allTopicsHref}
            allAudiencesHref={narrowed ? everyAudienceHref : undefined}
          />
        )
      )}
    </BrowseSidebarLayout>
  );
}

// The query box. Reads searchParams too, so it also sits inside <Suspense>.
async function QueryBox({ searchParams }: Pick<PageProps<"/search">, "searchParams">) {
  const [query, audience] = await Promise.all([searchedQuery(searchParams), searchedAudience(searchParams)]);
  return <SearchForm key={query} defaultValue={query} audience={audience} />;
}

/**
 * Server Action submission redirects to a shareable GET results page, which then focuses its result
 * count. A new search keeps the Audience filter chosen in Refine results, so the address carries
 * both; it starts again in every topic, since the topics a new search finds are its own. The field
 * is HeroUI's SearchField: Escape clears it. Like every public page's content, the results stream
 * in and show only with JavaScript on (components/NoScriptNotice.tsx).
 */
function SearchForm({ defaultValue, audience }: { defaultValue: string; audience: AudienceFilter | null }) {
  return (
    <SearchFormElement className="mt-5.5 flex max-w-2xl items-stretch gap-2.5">
      <SearchField name="q" defaultValue={defaultValue} aria-label="Search guides" variant="secondary" className="min-w-0 flex-1">
        <SearchField.Group className="h-auto min-h-11 rounded-field bg-background shadow-none focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus">
          <SearchField.SearchIcon className="text-kb-muted" />
          {/* min-w-0: an input's own width (its size, 20 characters) would otherwise be its least, and on a
              320 to 375 pixel phone push the clear button out of the field and scroll the icon away. */}
          <SearchField.Input maxLength={100} placeholder="Search guides…" autoComplete="off" className="min-w-0 py-2.5 text-base text-foreground" />
          {/* 44px to tap on phones and touch screens; the negative margin keeps the field 44px tall. */}
          <SearchField.ClearButton aria-label="Clear search" className={clearButtonTouch} />
        </SearchField.Group>
      </SearchField>
      {/* "all" from the form is no choice (app/search/actions.ts), so only a narrowing filter goes with it. */}
      {audience && audience !== "all" && <input type="hidden" name="audience" value={audience} />}
      {/* HeroUI's large primary pill, 44px tall like the search field beside it. */}
      <Button type="submit" variant="primary" size="lg" className="h-11">
        Search
      </Button>
    </SearchFormElement>
  );
}

export default function SearchPage({ searchParams }: PageProps<"/search">) {
  return (
    <main className={styles.shell}>
      <PageBreadcrumbs items={[{ label: "Home", href: "/" }, { label: "Search" }]} />

      <h1 className={styles.heading}>Search</h1>
      <Suspense fallback={<SearchForm defaultValue="" audience={null} />}>
        <QueryBox searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={<p className={styles.status}>Searching…</p>}>
        <Results searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
