import type { Metadata } from "next";
import { Suspense } from "react";
import { MagnifyingGlassIcon } from "@heroicons/react/24/outline";
import { Breadcrumbs, Button } from "@heroui/react";
import PageBreadcrumbs from "@/components/PageBreadcrumbs";
import { FULL_SEARCH_RESULT_LIMIT, normalizeSearchQuery, searchArticles } from "@/lib/data/search";
import ArticleList from "../article-list";
import { browseFocus, browseStyles as styles } from "../browse-styles";
import NoResults from "./no-results";
import { ResultsHeading, SearchFormElement } from "./search-focus";

export const metadata: Metadata = { title: "Search" };

// The search text as it is searched. A typed or shared link skips the form's server action, so the
// page normalizes it again and never quotes or fills the box with text that wasn't searched.
async function searchedQuery(searchParams: PageProps<"/search">["searchParams"]) {
  const { q } = await searchParams;
  return normalizeSearchQuery((Array.isArray(q) ? q[0] : q) ?? "");
}

// searchParams is read inside <Suspense> so the page shell is prerendered and results stream in.
async function Results({ searchParams }: Pick<PageProps<"/search">, "searchParams">) {
  const query = await searchedQuery(searchParams);

  if (!query) {
    return <p className={styles.status}>Type a word or two above to search every article.</p>;
  }

  const results = await searchArticles(query, FULL_SEARCH_RESULT_LIMIT + 1);
  const hasMore = results.length > FULL_SEARCH_RESULT_LIMIT;

  if (results.length === 0) {
    return (
      <>
        <ResultsHeading key={query} className={`mt-8 max-w-[50.625rem] rounded-sm text-2xl leading-[1.18] font-[720] tracking-[-0.045em] text-kb-heading wrap-anywhere ${browseFocus}`}>
          No articles match “{query}”
        </ResultsHeading>
        <NoResults />
      </>
    );
  }

  return (
    <>
      <ResultsHeading key={query} className={`${styles.status} rounded-sm font-normal ${browseFocus}`}>
        {hasMore
          ? `Showing the first ${FULL_SEARCH_RESULT_LIMIT} matches for “${query}”.`
          : `${results.length} ${results.length === 1 ? "article matches" : "articles match"} “${query}”`}
      </ResultsHeading>
      {/* h3: the titles sit under the result count's h2. */}
      <ArticleList articles={results.slice(0, FULL_SEARCH_RESULT_LIMIT)} heading="h3" className="mt-6 max-w-[50.625rem]" />
    </>
  );
}

// The query box. Reads searchParams too, so it also sits inside <Suspense>.
async function QueryBox({ searchParams }: Pick<PageProps<"/search">, "searchParams">) {
  return <SearchForm defaultValue={await searchedQuery(searchParams)} />;
}

// Server Action submission redirects to a shareable GET results page, which then focuses its result count.
function SearchForm({ defaultValue }: { defaultValue: string }) {
  return (
    <SearchFormElement className="mt-5.5 flex max-w-[35rem] items-stretch gap-2.5">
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
      <Suspense fallback={<SearchForm defaultValue="" />}>
        <QueryBox searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={<p className={styles.status}>Searching…</p>}>
        <Results searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
