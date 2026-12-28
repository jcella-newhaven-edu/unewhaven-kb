"use client";

import { useEffect, useRef, type ComponentProps, type ReactNode } from "react";
import Link from "next/link";
import { submitSearch } from "./actions";

// Set when someone submits a search, so the results page moves focus to its result count, and
// cleared by the first results heading that renders after it. Kept in memory only: a search link
// opened directly, or a full page load, never moves focus.
let submittedAt: number | null = null;
const SUBMIT_WINDOW_MS = 15_000;

/** Call when a search is submitted from somewhere other than the search form, such as the dialog. */
export function markSearchSubmitted() {
  submittedAt = Date.now();
}

function takeSubmittedSearch() {
  const recent = submittedAt !== null && Date.now() - submittedAt < SUBMIT_WINDOW_MS;
  submittedAt = null;
  return recent;
}

/** The search page's form. Works without JavaScript; with it, notes the search for ResultsHeading. */
export function SearchFormElement({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <form
      action={submitSearch}
      role="search"
      className={className}
      onSubmit={(event) => {
        const query = new FormData(event.currentTarget).get("q");
        if (typeof query === "string" && query.trim()) markSearchSubmitted();
      }}
    >
      {children}
    </form>
  );
}

/**
 * A link to another search on the results page, such as "Search all audiences". Following it is
 * a new search, so the new result count takes focus and is read out, as after the form: without
 * this, the link would go away with the old results and leave focus on the page itself. Only for
 * navigation in the same tab, which onNavigate is called for; a Ctrl or Cmd click isn't.
 */
export function SearchResultsLink(props: Omit<ComponentProps<typeof Link>, "onNavigate">) {
  return <Link {...props} onNavigate={markSearchSubmitted} />;
}

/**
 * The result count as a heading. After a submitted search it takes focus, so screen readers
 * read the count and keyboard users continue from the results. Render it with key={query}
 * so each new search mounts it again. `describedBy` names a note read after the count, such as
 * why guides for students come first.
 */
export function ResultsHeading({ className, describedBy, children }: { className?: string; describedBy?: string; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  // After every render, not only the first: searching again for the query already shown renders
  // this heading again without mounting a new one, and must use up the submitted search here.
  // Left waiting, it would move focus on a results page opened from a link moments later.
  useEffect(() => {
    if (takeSubmittedSearch()) heading.current?.focus();
  });
  return (
    <h2 ref={heading} id="search-results-heading" tabIndex={-1} aria-describedby={describedBy} className={className}>
      {children}
    </h2>
  );
}
