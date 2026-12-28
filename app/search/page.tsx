import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { MagnifyingGlassIcon } from "@heroicons/react/24/outline";
import { Breadcrumbs, Button } from "@heroui/react";
import PageBreadcrumbs from "@/components/PageBreadcrumbs";
import { audienceFilterPhrase, parseChosenAudienceFilter, type AudienceFilter } from "@/lib/article-audience";
import { FULL_SEARCH_RESULT_LIMIT, normalizeSearchQuery, searchGuides } from "@/lib/data/search";
import { allAudiencesSearchHref, searchedAudiencePhrase } from "@/lib/search-audience";
import ArticleList from "../article-list";
import AudienceSelect from "../audience-filter";
import { browseFocus, browseStyles as styles } from "../browse-styles";
import NoResults from "./no-results";
import { ResultsHeading, SearchFormElement } from "./search-focus";

export const metadata: Metadata = { title: "Search" };

// 44 pixels tall on phones, where it is a target of its own at the end of its line.
const audienceLink = `rounded-sm font-[650] text-link underline underline-offset-4 max-sm:inline-flex max-sm:min-h-11 max-sm:items-center ${browseFocus}`;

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

// searchParams is read inside <Suspense> so the page shell is prerendered and results stream in.
async function Results({ searchParams }: Pick<PageProps<"/search">, "searchParams">) {
  const [query, audience] = await Promise.all([searchedQuery(searchParams), searchedAudience(searchParams)]);

  if (!query) {
    return <p className={styles.status}>Type a word or two above to search every article.</p>;
  }

  const { results, inferredAudience } = await searchGuides(query, FULL_SEARCH_RESULT_LIMIT + 1, audience);
  const hasMore = results.length > FULL_SEARCH_RESULT_LIMIT;
  // "for students" after "articles", so the count says the list is narrowed by the filter.
  const phrase = audienceFilterPhrase(audience ?? "all");
  const forWhom = phrase ? ` ${phrase}` : "";
  // Keyed by the filter as well, so changing only the filter is a new search that takes focus.
  const key = `${audience ?? "none"}:${query}`;
  const narrowed = (audience !== null && audience !== "all") || inferredAudience !== null;
  // Read after the count when the count takes focus, and announced when it appears.
  const notice = inferredAudience && (
    <p id="search-audience-notice" role="status" className="mt-1.5 max-w-[50.625rem] text-sm leading-normal text-kb-muted">
      {results.length > 0 ? (
        <>
          Showing guides for {searchedAudiencePhrase(inferredAudience)} first, then guides for everyone, because your
          search mentions {searchedAudiencePhrase(inferredAudience)}.{" "}
          <Link href={allAudiencesSearchHref(query)} className={audienceLink}>Search all audiences</Link>
        </>
      ) : (
        // No results offer "Search all audiences" below, with the other ways to search again.
        `Guides only for ${searchedAudiencePhrase(inferredAudience === "students" ? "faculty_staff" : "students")} were left out, because your search mentions ${searchedAudiencePhrase(inferredAudience)}.`
      )}
    </p>
  );

  if (results.length === 0) {
    return (
      <>
        <ResultsHeading key={key} describedBy={notice ? "search-audience-notice" : undefined} className={`mt-8 max-w-[50.625rem] rounded-sm text-2xl leading-[1.18] font-[720] tracking-[-0.045em] text-kb-heading wrap-anywhere ${browseFocus}`}>
          No articles{forWhom} match “{query}”
        </ResultsHeading>
        {notice}
        <NoResults allAudiencesHref={narrowed ? allAudiencesSearchHref(query) : undefined} />
      </>
    );
  }

  return (
    <>
      <ResultsHeading key={key} describedBy={notice ? "search-audience-notice" : undefined} className={`${styles.status} rounded-sm font-normal ${browseFocus}`}>
        {hasMore
          ? `Showing the first ${FULL_SEARCH_RESULT_LIMIT} matches${forWhom} for “${query}”.`
          : `${results.length} ${results.length === 1 ? "article" : "articles"}${forWhom} ${results.length === 1 ? "matches" : "match"} “${query}”`}
      </ResultsHeading>
      {audience !== null && audience !== "all" && (
        <p className="mt-1.5 max-w-[50.625rem] text-sm leading-normal text-kb-muted">
          Guides for everyone are included. <Link href={allAudiencesSearchHref(query)} className={audienceLink}>Show all audiences</Link>
        </p>
      )}
      {notice}
      {/* h3: the titles sit under the result count's h2. */}
      <ArticleList articles={results.slice(0, FULL_SEARCH_RESULT_LIMIT)} heading="h3" className="mt-6 max-w-[50.625rem]" />
    </>
  );
}

// The query box. Reads searchParams too, so it also sits inside <Suspense>.
async function QueryBox({ searchParams }: Pick<PageProps<"/search">, "searchParams">) {
  const [query, audience] = await Promise.all([searchedQuery(searchParams), searchedAudience(searchParams)]);
  return <SearchForm defaultValue={query} audience={audience ?? "all"} />;
}

// Server Action submission redirects to a shareable GET results page, which then focuses its result
// count. The Audience filter goes with the search, so the address carries both.
function SearchForm({ defaultValue, audience }: { defaultValue: string; audience: AudienceFilter }) {
  return (
    <SearchFormElement className="mt-5.5 grid max-w-[35rem] gap-3">
      <div className="flex items-stretch gap-2.5">
        <label htmlFor="search-q" className="sr-only">
          Search articles
        </label>
        <div className="flex min-w-0 flex-1 items-center gap-2.5 rounded-[0.625rem] border border-kb-line bg-background px-3 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus">
          <MagnifyingGlassIcon aria-hidden="true" className="size-4.5 flex-none text-kb-muted" />
          <input
            id="search-q"
            name="q"
            type="search"
            maxLength={100}
            defaultValue={defaultValue}
            placeholder="Search articles…"
            autoComplete="off"
            className="min-w-0 w-full py-2.75 text-base text-foreground outline-none placeholder:text-kb-muted"
          />
        </div>
        <Button
          type="submit"
          className={`h-auto min-h-11 rounded-[0.625rem] bg-unh-secondary font-bold text-unh-primary hover:bg-unh-secondary-dark data-[hovered]:bg-unh-secondary-dark ${browseFocus}`}
        >
          Search
        </Button>
      </div>
      <AudienceSelect id="search-audience" value={audience} />
    </SearchFormElement>
  );
}

export default function SearchPage({ searchParams }: PageProps<"/search">) {
  return (
    <main className={styles.shell}>
      <PageBreadcrumbs>
        <Breadcrumbs.Item href="/">Home</Breadcrumbs.Item>
        <Breadcrumbs.Item>Search</Breadcrumbs.Item>
      </PageBreadcrumbs>

      <h1 className={styles.heading}>Search</h1>
      <Suspense fallback={<SearchForm defaultValue="" audience="all" />}>
        <QueryBox searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={<p className={styles.status}>Searching…</p>}>
        <Results searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
