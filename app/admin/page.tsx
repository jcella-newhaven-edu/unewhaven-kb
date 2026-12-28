import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Button, Dropdown, SearchField } from "@heroui/react";
import { CheckIcon, ChevronDownIcon } from "@heroicons/react/16/solid";
import { latestArticleEdit, listAdminArticles, type AdminArticleSummary } from "@/lib/admin/articles";
import type { AdminSession } from "@/lib/admin/auth";
import { audienceChoices, audienceName, isArticleAudience, type ArticleAudience } from "@/lib/article-audience";
import { submissionState, type ReviewRequest } from "@/lib/admin/review-request";
import { canPublish } from "@/lib/admin/roles";
import { isReviewDue, reviewDueState } from "@/lib/admin/review-due";
import { listArticleFeedback } from "@/lib/data/article-feedback";
import { listArticleViews, noViews } from "@/lib/data/article-views";
import { shortDate, siteDate } from "@/lib/date-format";
import { log } from "@/lib/log";
import { TRASH_RETENTION_DAYS } from "@/lib/trash";
import AdminFeedback from "./admin-feedback";
import { ClearNoticeQuery } from "./clear-notice-query";
import ArticleEditCells from "./article-edit-cells";
import ArticleFeedbackReport from "./article-feedback-report";
import ArticleStatusChips from "./article-status";
import { ArticleViewsCell } from "./article-views";
import { articleSortValues, hasMyReviews, myReviewCount, opensOnMyReviews, type ArticleSortKey } from "./article-list-view";
import { articleStatuses, matchesStatus, statusCounts, type ArticleStatus } from "./article-status-filters";
import { AdminCreateLink, AdminGate, AdminHeader, AdminPage } from "./shell";
import { adminStyles, adminTable } from "./admin-styles";
import { ArticleRowActions } from "./article-row-actions";
import { LastReviewedCell } from "./last-reviewed";
import { TabLabel } from "./tab-label";
import { compareSortValues, directionLabel, MobileSort, nextSort, parseSort, SortHeader, type SortColumn, type SortState } from "./table-sort";
import { ColumnResizeHandle, HiddenSortNote, TableView, TableViewMenu, TableViewScroll } from "./table-view";
import { readTableView } from "./table-view-server";
import { articlesView } from "./table-views";

type AdminSearch = {
  error?: string | string[];
  status?: string | string[];
  trashed?: string | string[];
  q?: string | string[];
  sort?: string | string[];
  dir?: string | string[];
  review?: string | string[];
  owner?: string | string[];
  audience?: string | string[];
  reviewed?: string | string[];
};

type ArticleFilters = {
  status: ArticleStatus;
  search: string;
  sort: SortState<ArticleSortKey>;
  reviewDue: boolean;
  owner: string;
  /** "all", or the one audience to list: the exact value, unlike the public filter. */
  audience: "all" | ArticleAudience;
};

// Their widths, and which of them show, come from the table's column view (articlesView).
const columns: SortColumn<ArticleSortKey>[] = [
  { key: "title", label: "Article" },
  { key: "status", label: "Status" },
  { key: "author", label: "Author" },
  { key: "published", label: "First published", initialDirection: "desc" },
  { key: "updated", label: "Last edited", initialDirection: "desc" },
  // Oldest first: the articles that have gone longest without a review.
  { key: "reviewed", label: "Last reviewed", initialDirection: "asc" },
  // Most viewed first.
  { key: "views", label: "Views (30 days)", initialDirection: "desc" },
];

const defaultSort: SortState<ArticleSortKey> = { key: "updated", direction: "desc" };

function isDefaultSort(sort: SortState<ArticleSortKey>) {
  return sort.key === defaultSort.key && sort.direction === defaultSort.direction;
}

/**
 * The list's address for these filters. With keepAll, an address that would have no filters says
 * owner=all instead, so it shows every article rather than opening on My reviews again.
 */
function articleListQuery({ status, search, sort, reviewDue, owner, audience }: ArticleFilters, keepAll: boolean) {
  const params = new URLSearchParams();
  if (status !== "all") params.set("status", status);
  if (search) params.set("q", search);
  if (reviewDue) params.set("review", "due");
  if (owner !== "all") params.set("owner", owner);
  if (audience !== "all") params.set("audience", audience);
  if (!isDefaultSort(sort)) {
    params.set("sort", sort.key);
    params.set("dir", sort.direction);
  }
  if (keepAll && !params.size) params.set("owner", "all");
  return params.toString();
}

function articleListHref(filters: ArticleFilters, keepAll: boolean) {
  const query = articleListQuery(filters, keepAll);
  return query ? `/admin?${query}` : "/admin";
}

/** The Owner filter's choices. `me` is offered even when they own nothing, for My reviews. */
function ownerOptions(articles: AdminArticleSummary[], me: AdminSession | null) {
  const owners = new Map<string, string>();
  if (me) owners.set(me.id, me.displayName);
  for (const { ownerId, ownerName } of articles) {
    if (ownerId && ownerName) owners.set(ownerId, ownerName);
  }
  return [
    { value: "all", label: "All owners" },
    { value: "unassigned", label: "Unassigned" },
    ...Array.from(owners, ([value, label]) => ({ value, label }))
      .sort((left, right) => left.label.localeCompare(right.label)),
  ];
}

// The Audience filter's choices. Each lists only the articles with that exact audience, so editors
// can find every guide labelled for one group, or every guide with no label.
const audienceOptions = [{ value: "all", label: "All audiences" }, ...audienceChoices] as const;

/** "Submitted 27 Dec 2026 by Sam" or "Returned … by Alex", under the article's title. */
function SubmissionDetail({ request }: { request: ReviewRequest }) {
  const date = request.returnedAt ?? request.submittedAt;
  const name = request.returnedAt ? request.returnerName : request.submitterName;
  return (
    <span className={adminStyles.rowDetail}>
      {request.returnedAt ? "Returned " : "Submitted for review "}
      <time dateTime={date.toISOString()}>{siteDate.format(date)}</time>
      {name && ` by ${name}`}
    </span>
  );
}

// My reviews and Due for review: links that turn a filter on or off, with a count. One that's on
// is filled with the heading colour (at least 12:1 against an off toggle in both themes), bold and
// ticked, so it doesn't depend on a faint tint or on colour alone. Only off toggles get the hover
// tint, so hovering one can't make it look on.
const filterToggle = "inline-flex items-center max-[52rem]:min-h-11 gap-2 rounded-lg border border-kb-line bg-kb-panel px-3 py-2 text-sm font-medium text-kb-muted not-aria-[current=true]:hover:bg-kb-hover not-aria-[current=true]:hover:text-kb-heading aria-[current=true]:border-transparent aria-[current=true]:bg-kb-heading aria-[current=true]:font-bold aria-[current=true]:text-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

function FilterToggle({ href, on, label, count }: { href: string; on: boolean; label: string; count: number }) {
  return (
    <Link href={href} aria-current={on ? "true" : undefined} prefetch={false} className={filterToggle}>
      {on && <CheckIcon aria-hidden="true" className="size-4 shrink-0" />}
      {label} <span className="text-xs">{count}</span>
    </Link>
  );
}

// The article list matters more than the feedback counts, so a failed feedback query only
// replaces the report with a message.
async function readArticleFeedback() {
  try {
    return await listArticleFeedback();
  } catch (error) {
    unstable_rethrow(error);
    log("error", "Reader feedback could not be loaded.", { error });
    return null;
  }
}

// Like the feedback report: a failed view count query only blanks the Views column.
async function readArticleViews() {
  try {
    return await listArticleViews();
  } catch (error) {
    unstable_rethrow(error);
    log("error", "Article view counts could not be loaded.", { error });
    return null;
  }
}

export default function AdminIndex({ searchParams }: { searchParams: Promise<AdminSearch> }) {
  return (
    <AdminPage>
      <AdminGate
        section="articles"
        searchParams={searchParams}
        render={async (session) => {
          const [query, listed, feedback, views, columnView] = await Promise.all([
            searchParams, listAdminArticles(), readArticleFeedback(), readArticleViews(), readTableView(articlesView),
          ]);
          // One clock for the whole list, so the filter, its count and the chips agree.
          const now = new Date();
          const articles = listed.map((article) => {
            const reviewState = reviewDueState(article.reviewDueOn, now);
            return {
              ...article,
              reviewState,
              reviewDue: isReviewDue(reviewState),
              views: views ? views.get(article.slug) ?? noViews : null,
            };
          });
          const showAttribution = session.role === "admin";
          // My reviews is Owner = me together with Due for review. A plain visit opens on it for
          // someone with reviews due, so every link that turns the filters off must say so.
          const myReviewsShown = hasMyReviews(session.role);
          const myCount = myReviewsShown ? myReviewCount(articles, session.id) : 0;
          const startOnMyReviews = opensOnMyReviews({ query, role: session.role, count: myCount });
          const keepAll = myCount > 0;
          const listHref = (next: ArticleFilters) => articleListHref(next, keepAll);
          const current = articleStatuses.find(({ value }) => value === query.status)?.value ?? "all";
          const reviewDue = startOnMyReviews || query.review === "due";
          const search = typeof query.q === "string" ? query.q.trim().slice(0, 120) : "";
          const owners = ownerOptions(articles, myReviewsShown ? session : null);
          const ownerQuery = startOnMyReviews ? session.id : query.owner;
          const selectedOwner = owners.find(({ value }) => value === ownerQuery) ?? owners[0];
          const owner = selectedOwner.value;
          const myReviews = myReviewsShown && reviewDue && owner === session.id;
          const audienceQuery = typeof query.audience === "string" ? query.audience : undefined;
          const audience = isArticleAudience(audienceQuery) ? audienceQuery : "all";
          const selectedAudience = audienceOptions.find(({ value }) => value === audience) ?? audienceOptions[0];
          const visibleColumns = columns.filter(({ key }) => key !== "author" || showAttribution);
          // The columns this person can show or hide: Author is for administrators only.
          const viewColumns = [...visibleColumns.map(({ key }) => key), "actions"];
          const sort = parseSort(query, visibleColumns, defaultSort);
          const sortLabel = visibleColumns.find(({ key }) => key === sort.key)?.label ?? sort.key;
          const filters: ArticleFilters = { status: current, search, sort, reviewDue, owner, audience };
          const sortHref = (next: SortState<ArticleSortKey>) => listHref({ ...filters, sort: next });
          const returnQuery = articleListQuery(filters, keepAll);
          const term = search.toLowerCase();
          const owned = articles.filter((article) => (
            (owner === "all" || (owner === "unassigned" ? !article.ownerAssigned : article.ownerId === owner))
            && (audience === "all" || article.audience === audience)
          ));
          const counts = statusCounts(owned);
          const approver = canPublish(session.role);
          const reviewCount = owned.filter((article) => article.reviewDue).length;
          const entries = owned.filter((article) => (
            matchesStatus(article, current) && (!reviewDue || article.reviewDue)
            && (!term || [article.title, article.summary, ...article.topics.map((topic) => topic.title), ...article.keywords]
              .some((value) => value.toLowerCase().includes(term)))
          ));
          if (!isDefaultSort(sort)) {
            const value = articleSortValues[sort.key];
            entries.sort((left, right) => compareSortValues(value(left), value(right), sort.direction));
          }

          return (
            <>
              <AdminHeader title="Articles" actions={<AdminCreateLink section="articles" />} />
              {query.trashed === "1" && (
                <AdminFeedback status="success" className="mb-5 max-w-3xl">
                  Article moved to the trash. An administrator can restore it for {TRASH_RETENTION_DAYS} days.{" "}
                  {session.role === "admin" && <Link href="/admin/trash" className={adminStyles.backLink} prefetch={false}>Open Trash</Link>}
                </AdminFeedback>
              )}
              {query.reviewed === "1" && <AdminFeedback status="success" className="mb-5 max-w-3xl">Review recorded.</AdminFeedback>}
              <ClearNoticeQuery names={["trashed", "reviewed"]} />
              {/* The column view (articlesView) is for the table layout: from 52rem. Phone cards keep
                  their own short set of details, so the Columns button and resize handles hide there. */}
              <TableView config={articlesView} available={viewColumns} initial={columnView.raw} className={adminStyles.directory}>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-kb-line px-4 py-3.5 max-[42rem]:p-3">
                  <nav aria-label="Publication status" className="flex flex-wrap gap-1 rounded-[0.625rem] border border-kb-line bg-kb-panel p-1">
                    {articleStatuses.map(({ value, label }) => (
                      <Link
                        key={value}
                        href={listHref({ ...filters, status: value })}
                        aria-current={value === current ? "page" : undefined}
                        prefetch={false}
                        className={`${adminStyles.tab} inline-flex items-center gap-[0.35rem] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus max-[42rem]:px-2`}
                      >
                        <TabLabel current={value === current}>{label}</TabLabel>
                        <span className="min-w-[1.2rem] text-end text-xs text-kb-muted max-[42rem]:min-w-0">{counts[value]}</span>
                      </Link>
                    ))}
                  </nav>
                  {/* Kept together: My reviews is Due for review narrowed to the signed-in person. */}
                  <div className="flex flex-wrap gap-2">
                    {myReviewsShown && (
                      <FilterToggle
                        href={listHref(myReviews ? { ...filters, owner: "all", reviewDue: false } : { ...filters, owner: session.id, reviewDue: true })}
                        on={myReviews}
                        label="My reviews"
                        count={myCount}
                      />
                    )}
                    <FilterToggle href={listHref({ ...filters, reviewDue: !reviewDue })} on={reviewDue} label="Due for review" count={reviewCount} />
                  </div>
                  <Dropdown>
                    <Button type="button" variant="secondary" size="sm" className="min-w-0 max-w-full border border-kb-line bg-kb-panel">
                      <span className="truncate">Owner: {selectedOwner.label}</span>
                      <ChevronDownIcon aria-hidden="true" className="size-4 shrink-0" />
                    </Button>
                    <Dropdown.Popover className="min-w-48 max-w-[min(20rem,calc(100vw_-_2rem))]">
                      <Dropdown.Menu aria-label="Filter by owner" className="max-h-64 overflow-y-auto">
                        {owners.map(({ value, label }) => (
                          <Dropdown.Item
                            key={value}
                            id={value}
                            href={listHref({ ...filters, owner: value })}
                            aria-current={value === owner ? "true" : undefined}
                            textValue={label}
                            className="whitespace-normal wrap-anywhere aria-[current=true]:font-semibold"
                          >
                            {label}
                          </Dropdown.Item>
                        ))}
                      </Dropdown.Menu>
                    </Dropdown.Popover>
                  </Dropdown>
                  <Dropdown>
                    <Button type="button" variant="secondary" size="sm" className="min-w-0 max-w-full border border-kb-line bg-kb-panel max-[52rem]:min-h-11">
                      <span className="truncate">Audience: {selectedAudience.label}</span>
                      <ChevronDownIcon aria-hidden="true" className="size-4 shrink-0" />
                    </Button>
                    <Dropdown.Popover className="min-w-48 max-w-[min(20rem,calc(100vw_-_2rem))]">
                      <Dropdown.Menu aria-label="Filter by audience">
                        {audienceOptions.map(({ value, label }) => (
                          <Dropdown.Item
                            key={value}
                            id={value}
                            href={listHref({ ...filters, audience: value })}
                            aria-current={value === audience ? "true" : undefined}
                            textValue={label}
                            className="whitespace-normal wrap-anywhere aria-[current=true]:font-semibold"
                          >
                            {label}
                          </Dropdown.Item>
                        ))}
                      </Dropdown.Menu>
                    </Dropdown.Popover>
                  </Dropdown>
                  <form action="/admin" method="get" className="flex min-w-[min(19rem,100%)] max-w-[27rem] flex-1 items-center gap-2 [&>[data-slot=search-field]]:min-w-0 [&>[data-slot=search-field]]:flex-1 [&>button]:shrink-0">
                    {current !== "all" && <input type="hidden" name="status" value={current} />}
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
                        <SearchField.ClearButton />
                      </SearchField.Group>
                    </SearchField>
                    <Button type="submit" variant="secondary" size="sm">Search</Button>
                  </form>
                  {!!entries.length && <div className="max-[52rem]:hidden"><TableViewMenu /></div>}
                </div>

                {!!entries.length && <MobileSort columns={visibleColumns} active={sort} hrefFor={sortHref} />}
                {entries.length ? (
                  <>
                    <HiddenSortNote column={sort.key} label={sortLabel} direction={directionLabel(sort.direction)} />
                    <TableViewScroll className="rounded-b-xl">
                      <table className={adminTable.table} aria-label="Articles">
                        <thead className={adminTable.head}>
                          <tr>
                            {visibleColumns.map((column) => (
                              <SortHeader key={column.key} col={column.key} column={column} active={sort} href={sortHref(nextSort(column, sort))}>
                                <ColumnResizeHandle column={column.key} />
                              </SortHeader>
                            ))}
                            <th scope="col" data-col="actions" className={adminTable.column}>Actions</th>
                          </tr>
                        </thead>
                        <tbody className={adminTable.body}>
                          {entries.map((article) => {
                            const href = `/admin/articles/${encodeURIComponent(article.slug)}`;
                            const { edited, editorName, editorId } = latestArticleEdit(article);
                            return (
                              <tr key={article.slug} className={adminTable.row}>
                                <th scope="row" data-col="title" className={adminTable.name}>
                                  <div className="grid gap-[0.2rem]">
                                    <Link href={href} className={adminStyles.rowLink} prefetch={false}>
                                      {article.title}
                                    </Link>
                                    <span className={adminStyles.rowDetail}>
                                      {article.topics.length ? article.topics.map(({ title }) => title).join(" · ") : article.topicTitle}
                                    </span>
                                    {/* The live article's, which readers see; a working draft may change it. */}
                                    {article.audience !== "everyone" && (
                                      <span className={adminStyles.rowDetail}>Audience: {audienceName(article.audience)}</span>
                                    )}
                                    {article.workingDraftUpdated && <span className={adminStyles.rowDetail}>Working draft</span>}
                                    {article.reviewRequest && <SubmissionDetail request={article.reviewRequest} />}
                                    {article.ownerName && <span className={adminStyles.rowDetail}>Owner {article.ownerName}</span>}
                                    {article.reviewDueOn && (
                                      <span className={adminStyles.rowDetail}>
                                        {article.reviewDue ? "Review due " : "Review on "}
                                        <time dateTime={article.reviewDueOn}>{shortDate.format(new Date(article.reviewDueOn))}</time>
                                      </span>
                                    )}
                                  </div>
                                </th>
                                <td data-col="status" className={adminTable.plainCell}>
                                  <ArticleStatusChips
                                    published={article.published}
                                    reviewState={article.reviewState}
                                    submission={submissionState(article.reviewRequest)}
                                  />
                                </td>
                                <ArticleEditCells
                                  authorName={article.authorName}
                                  authorId={article.authorId}
                                  publishedAt={article.publishedAt}
                                  edited={edited}
                                  editorName={editorName}
                                  editorId={editorId}
                                  showAttribution={showAttribution}
                                  sortedByPublished={sort.key === "published"}
                                />
                                <LastReviewedCell
                                  reviewedAt={article.lastReviewedAt}
                                  reviewerName={article.lastReviewerName}
                                  showAttribution={showAttribution}
                                />
                                <ArticleViewsCell views={article.views} />
                                <td data-col="actions" className={adminTable.actions}>
                                  <ArticleRowActions
                                    slug={article.slug}
                                    title={article.title}
                                    sourceTitle={article.workingDraftTitle ?? article.title}
                                    published={article.published}
                                    updatedToken={article.updatedToken}
                                    reviewToken={article.reviewToken}
                                    draftToken={article.workingDraftToken ?? ""}
                                    returnQuery={returnQuery}
                                    canReview={approver}
                                    canTrash={showAttribution}
                                  />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </TableViewScroll>
                  </>
                ) : (
                  <div className={adminStyles.emptyResults}>
                    <p>{search
                      ? "No articles match this search."
                      : myReviews && current === "all" ? "None of your articles are due for review."
                      : myReviews ? "None of your articles due for review match this status."
                      : reviewDue ? "No matching articles are due for review."
                        : owner !== "all" ? "No articles match this owner filter."
                        : audience !== "all" ? "No articles have this audience."
                        : current === "all" ? "No articles yet."
                          : current === "draft" ? "No drafts."
                            : current === "working" ? "No working drafts."
                              : current === "review" ? "No changes are awaiting review." : "No published articles."}</p>
                    {search && <Link className={adminStyles.backLink} href={listHref({ ...filters, search: "" })} prefetch={false}>Clear search</Link>}
                    {/* A status tab can hide reviews My reviews counts, so offer every status first. Show all
                        articles clears every filter, not only My reviews; the sort only orders the list. */}
                    {!search && myReviews && current !== "all" && <Link className={adminStyles.backLink} href={listHref({ ...filters, status: "all" })} prefetch={false}>Show all statuses</Link>}
                    {!search && myReviews && <Link className={adminStyles.backLink} href={listHref({ ...filters, status: "all", owner: "all", reviewDue: false })} prefetch={false}>Show all articles</Link>}
                    {!search && !myReviews && owner !== "all" && <Link className={adminStyles.backLink} href={listHref({ ...filters, owner: "all" })} prefetch={false}>Clear owner filter</Link>}
                    {!search && !myReviews && owner === "all" && audience !== "all" && <Link className={adminStyles.backLink} href={listHref({ ...filters, audience: "all" })} prefetch={false}>Clear audience filter</Link>}
                  </div>
                )}
              </TableView>
              <ArticleFeedbackReport feedback={feedback} views={views} />
            </>
          );
        }}
      />
    </AdminPage>
  );
}
