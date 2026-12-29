import Link from "next/link";
import { Button, Chip, Disclosure, SearchField } from "@heroui/react";
import { AdjustmentsHorizontalIcon } from "@heroicons/react/20/solid";
import { CheckIcon } from "@heroicons/react/16/solid";
import { articleStatuses, audienceOptions, isDefaultSort, type ArticleList } from "@/lib/admin/article-list";
import { clearButtonTouch } from "../browse-styles";
import FilterDropdown from "./filter-dropdown";
import StatusTabs from "./status-tabs";
import { SortMenu } from "./table-sort";
import { TableViewMenu } from "./table-view";

// My reviews and Due for review: links that turn a filter on or off, with a count. One that's on
// is filled with the heading colour (at least 12:1 against an off toggle in both themes), bold and
// ticked, so it doesn't depend on a faint tint or on colour alone. Only off toggles get the hover
// tint, so hovering one can't make it look on. Pill-shaped like the site's buttons, and 44px tall on
// phone cards and touch screens.
const filterToggle = "inline-flex items-center gap-2 rounded-full border border-kb-line bg-kb-panel px-3.5 py-2 text-sm font-medium text-kb-muted max-table:min-h-11 touch:min-h-11 not-aria-[current=true]:hover:bg-kb-hover not-aria-[current=true]:hover:text-kb-heading aria-[current=true]:border-transparent aria-[current=true]:bg-kb-heading aria-[current=true]:font-bold aria-[current=true]:text-background kb-focus";

function FilterToggle({ href, on, label, count }: { href: string; on: boolean; label: string; count: number }) {
  return (
    <Link href={href} aria-current={on ? "true" : undefined} prefetch={false} className={filterToggle}>
      {on && <CheckIcon aria-hidden="true" className="size-4 shrink-0" />}
      {label} <span className="text-xs">{count}</span>
    </Link>
  );
}

/**
 * The Articles list's controls, above the table: the status tabs, My reviews and Due for review,
 * the Owner and Audience filters, the search and the Columns menu. Every filter is in the address.
 *
 * Narrower than the table layout (52rem), where the list is phone cards, Owner, Audience and the
 * sort go into a Filters disclosure (HeroUI's Disclosure, like the search page's on phones), which
 * counts how many filters are on and says what's chosen, so the first article starts near the top
 * of the screen. The tabs stay one row that scrolls sideways, and the search stays in view.
 */
export default function ArticlesToolbar({ list, sessionId, hasEntries }: {
  list: ArticleList;
  sessionId: string;
  /** Whether the list has rows: the sort and Columns menus are for a list with something in it. */
  hasEntries: boolean;
}) {
  const { filters, href, counts, myReviewsShown, myReviews, myCount, reviewCount, owners, columns } = list;
  const { status, search, sort, reviewDue, owner, audience } = filters;
  const tabs = articleStatuses.map(({ value, label }) => ({
    value, label, count: counts[value], href: href({ status: value }), current: value === status,
  }));
  const ownerChoices = owners.map(({ value, label }) => ({ value, label, href: href({ owner: value }) }));
  const audienceChoices = audienceOptions.map(({ value, label }) => ({ value, label, href: href({ audience: value }) }));
  const ownerFilter = <FilterDropdown name="Owner" menuLabel="Filter by owner" choices={ownerChoices} selected={owner} />;
  const audienceFilter = (
    <FilterDropdown
      name="Audience"
      menuLabel="Filter by audience"
      choices={audienceChoices}
      selected={audience}
    />
  );
  const summary = [
    `Owner: ${list.selectedOwner.label}`,
    `Audience: ${list.selectedAudience.label}`,
    ...hasEntries ? [`Sorted by ${list.sortLabel}`] : [],
  ].join(", ");

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-kb-line px-4 py-3.5 max-sm:p-3">
      <StatusTabs tabs={tabs} />
      {/* Kept together: My reviews is Due for review narrowed to the signed-in person. */}
      <div className="flex flex-wrap gap-2">
        {myReviewsShown && (
          <FilterToggle
            href={href(myReviews ? { owner: "all", reviewDue: false } : { owner: sessionId, reviewDue: true })}
            on={myReviews}
            label="My reviews"
            count={myCount}
          />
        )}
        <FilterToggle href={href({ reviewDue: !reviewDue })} on={reviewDue} label="Due for review" count={reviewCount} />
      </div>
      <div className="contents max-table:hidden">
        {ownerFilter}
        {audienceFilter}
      </div>
      <form action="/admin" method="get" className="flex min-w-[min(19rem,100%)] max-w-md flex-1 items-center gap-2 [&>[data-slot=search-field]]:min-w-0 [&>[data-slot=search-field]]:flex-1 [&>button]:shrink-0">
        {status !== "all" && <input type="hidden" name="status" value={status} />}
        {reviewDue && <input type="hidden" name="review" value="due" />}
        {owner !== "all" && <input type="hidden" name="owner" value={owner} />}
        {audience !== "all" && <input type="hidden" name="audience" value={audience} />}
        {!isDefaultSort(sort) && (
          <>
            <input type="hidden" name="sort" value={sort.key} />
            <input type="hidden" name="dir" value={sort.direction} />
          </>
        )}
        <SearchField key={search} aria-label="Search articles" name="q" defaultValue={search} fullWidth>
          <SearchField.Group>
            <SearchField.SearchIcon />
            <SearchField.Input placeholder="Search title, topic or keyword" maxLength={120} />
            <SearchField.ClearButton aria-label="Clear search" className={clearButtonTouch} />
          </SearchField.Group>
        </SearchField>
        <Button type="submit" variant="secondary" size="sm" className="touch:min-h-11">Search</Button>
      </form>
      {hasEntries && <div className="max-table:hidden"><TableViewMenu /></div>}
      <Disclosure className="group/filters w-full rounded-xl border border-kb-line bg-background data-[expanded=true]:bg-kb-panel/40 table:hidden">
        <Disclosure.Heading level={2}>
          <Disclosure.Trigger className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3.5 py-2 text-start group-data-[expanded=true]/filters:rounded-b-none hover:bg-kb-hover">
            <AdjustmentsHorizontalIcon aria-hidden="true" className="size-5 flex-none text-link" />
            <span className="grid min-w-0 flex-1">
              <span className="flex items-center gap-2 text-md leading-snug font-bold text-kb-heading">
                Filters
                {/* The spaces between the parts are for the button's name; the layout drops them on screen. */}
                {list.activeFilters > 0 && (
                  <>
                    <span className="sr-only">,</span>{" "}
                    <Chip size="sm" className="rounded-full bg-kb-highlight px-2 text-xs font-bold text-kb-heading">{`${list.activeFilters} active`}</Chip>
                  </>
                )}
              </span>
              <span className="sr-only">.</span>{" "}
              <span className="text-sm leading-snug text-kb-muted wrap-anywhere">{summary}</span>
            </span>
            <Disclosure.Indicator aria-hidden="true" className="text-kb-muted" />
          </Disclosure.Trigger>
        </Disclosure.Heading>
        <Disclosure.Content>
          <Disclosure.Body className="flex flex-wrap gap-2 border-t border-kb-line p-3">
            {ownerFilter}
            {audienceFilter}
            {hasEntries && <SortMenu columns={columns} active={sort} hrefFor={(next) => href({ sort: next })} />}
          </Disclosure.Body>
        </Disclosure.Content>
      </Disclosure>
    </div>
  );
}
