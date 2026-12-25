import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Button, Dropdown, SearchField } from "@heroui/react";
import { ChevronDownIcon } from "@heroicons/react/16/solid";
import { latestArticleEdit, listAdminArticles, type AdminArticleSummary } from "@/lib/admin/articles";
import { isReviewDue, reviewDueState } from "@/lib/admin/review-due";
import { listArticleFeedback } from "@/lib/data/article-feedback";
import { shortDate, siteDate } from "@/lib/date-format";
import { log } from "@/lib/log";
import { TRASH_RETENTION_DAYS } from "@/lib/trash";
import AdminFeedback from "./admin-feedback";
import ArticleFeedbackReport from "./article-feedback-report";
import ArticleStatusChips from "./article-status";
import { AdminCreateLink, AdminGate, AdminHeader, AdminPage } from "./shell";
import { adminStyles, adminTable } from "./admin-styles";
import { MoveToTrash } from "./articles/move-to-trash";
import MarkReviewed from "./articles/mark-reviewed";
import { AdminEditLink } from "./row-actions";
import { compareSortValues, MobileSort, nextSort, parseSort, SortHeader, type SortColumn, type SortState } from "./table-sort";

type AdminSearch = {
  error?: string | string[];
  status?: string | string[];
  trashed?: string | string[];
  q?: string | string[];
  sort?: string | string[];
  dir?: string | string[];
  review?: string | string[];
  owner?: string | string[];
  reviewed?: string | string[];
};

const statuses = [
  { value: "all", label: "All articles" },
  { value: "draft", label: "Drafts" },
  { value: "published", label: "Published" },
  { value: "working", label: "Working drafts" },
] as const;
type ArticleStatus = (typeof statuses)[number]["value"];

type ArticleSortKey = "title" | "status" | "author" | "published" | "updated";
type ArticleFilters = {
  status: ArticleStatus;
  search: string;
  sort: SortState<ArticleSortKey>;
  reviewDue: boolean;
  owner: string;
};

const columns: (SortColumn<ArticleSortKey> & { className?: string })[] = [
  { key: "title", label: "Article", className: "w-[29%]" },
  { key: "status", label: "Status", className: "w-[14%]" },
  { key: "author", label: "Author" },
  { key: "published", label: "First published", initialDirection: "desc", className: "w-[16%]" },
  { key: "updated", label: "Last edited", initialDirection: "desc" },
];

const defaultSort: SortState<ArticleSortKey> = { key: "updated", direction: "desc" };

const sortValues: Record<ArticleSortKey, (article: AdminArticleSummary) => string | number | null> = {
  title: (article) => article.title,
  status: (article) => Number(article.published),
  author: (article) => article.authorName,
  published: (article) => article.publishedAt?.getTime() ?? null,
  updated: (article) => latestArticleEdit(article).token,
};

function isDefaultSort(sort: SortState<ArticleSortKey>) {
  return sort.key === defaultSort.key && sort.direction === defaultSort.direction;
}

function articleListQuery({ status, search, sort, reviewDue, owner }: ArticleFilters) {
  const params = new URLSearchParams();
  if (status !== "all") params.set("status", status);
  if (search) params.set("q", search);
  if (reviewDue) params.set("review", "due");
  if (owner !== "all") params.set("owner", owner);
  if (!isDefaultSort(sort)) {
    params.set("sort", sort.key);
    params.set("dir", sort.direction);
  }
  return params.toString();
}

function articleListHref(filters: ArticleFilters) {
  const query = articleListQuery(filters);
  return query ? `/admin?${query}` : "/admin";
}

function ownerOptions(articles: AdminArticleSummary[]) {
  const owners = new Map<string, string>();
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

function matchesStatus(article: AdminArticleSummary, status: ArticleStatus) {
  switch (status) {
    case "published": return article.published;
    case "draft": return !article.published;
    case "working": return article.workingDraftUpdated !== null;
    default: return true;
  }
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

export default function AdminIndex({ searchParams }: { searchParams: Promise<AdminSearch> }) {
  return (
    <AdminPage>
      <AdminGate
        searchParams={searchParams}
        render={async (session) => {
          const [query, listed, feedback] = await Promise.all([searchParams, listAdminArticles(), readArticleFeedback()]);
          // One clock for the whole list, so the filter, its count and the chips agree.
          const now = new Date();
          const articles = listed.map((article) => {
            const reviewState = reviewDueState(article.reviewDueOn, now);
            return { ...article, reviewState, reviewDue: isReviewDue(reviewState) };
          });
          const showAttribution = session.role === "admin";
          const current = statuses.find(({ value }) => value === query.status)?.value ?? "all";
          const reviewDue = query.review === "due";
          const search = typeof query.q === "string" ? query.q.trim().slice(0, 120) : "";
          const owners = ownerOptions(articles);
          const selectedOwner = owners.find(({ value }) => value === query.owner) ?? owners[0];
          const owner = selectedOwner.value;
          const visibleColumns = columns.filter(({ key }) => key !== "author" || showAttribution);
          const sort = parseSort(query, visibleColumns, defaultSort);
          const filters = { status: current, search, sort, reviewDue, owner };
          const sortHref = (next: SortState<ArticleSortKey>) => articleListHref({ ...filters, sort: next });
          const returnQuery = articleListQuery(filters);
          const term = search.toLowerCase();
          const owned = owner === "all" ? articles : articles.filter((article) => (
            owner === "unassigned" ? !article.ownerAssigned : article.ownerId === owner
          ));
          const published = owned.filter((article) => article.published).length;
          const counts = {
            all: owned.length,
            draft: owned.length - published,
            published,
            working: owned.filter((article) => article.workingDraftUpdated).length,
          };
          const reviewCount = owned.filter((article) => article.reviewDue).length;
          const entries = owned.filter((article) => (
            matchesStatus(article, current) && (!reviewDue || article.reviewDue)
            && (!term || [article.title, article.summary, ...article.topics.map((topic) => topic.title)]
              .some((value) => value.toLowerCase().includes(term)))
          ));
          if (!isDefaultSort(sort)) {
            const value = sortValues[sort.key];
            entries.sort((left, right) => compareSortValues(value(left), value(right), sort.direction));
          }

          return (
            <>
              <AdminHeader title="Articles" session={session} actions={<AdminCreateLink section="articles" />} />
              {query.trashed === "1" && (
                <AdminFeedback status="success" className="mb-5 max-w-3xl">
                  Article moved to the trash. An administrator can restore it for {TRASH_RETENTION_DAYS} days.{" "}
                  {session.role === "admin" && <Link href="/admin/trash" className={adminStyles.backLink} prefetch={false}>Open Trash</Link>}
                </AdminFeedback>
              )}
              {query.reviewed === "1" && <AdminFeedback status="success" className="mb-5 max-w-3xl">Review recorded.</AdminFeedback>}
              <div className={adminStyles.directory}>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-kb-line px-4 py-3.5 max-[42rem]:p-3">
                  <nav aria-label="Publication status" className="flex flex-wrap gap-1 rounded-[0.625rem] border border-kb-line bg-kb-panel p-1">
                    {statuses.map(({ value, label }) => (
                      <Link
                        key={value}
                        href={articleListHref({ ...filters, status: value })}
                        aria-current={value === current ? "page" : undefined}
                        prefetch={false}
                        className="inline-flex items-center gap-[0.35rem] rounded-md px-[0.7rem] py-[0.4rem] text-sm font-semibold text-kb-muted hover:bg-kb-hover hover:text-kb-heading aria-[current=page]:bg-kb-hover aria-[current=page]:text-kb-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus max-[42rem]:px-2"
                      >
                        {label}
                        <span className="min-w-[1.2rem] text-end text-xs text-kb-muted max-[42rem]:min-w-0">{counts[value]}</span>
                      </Link>
                    ))}
                  </nav>
                  <Link
                    href={articleListHref({ ...filters, reviewDue: !reviewDue })}
                    aria-current={reviewDue ? "true" : undefined}
                    prefetch={false}
                    className="inline-flex items-center gap-2 rounded-lg border border-kb-line bg-kb-panel px-3 py-2 text-sm font-semibold text-kb-muted hover:bg-kb-hover hover:text-kb-heading aria-[current=true]:bg-kb-highlight aria-[current=true]:text-kb-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  >
                    Due for review <span className="text-xs">{reviewCount}</span>
                  </Link>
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
                            href={articleListHref({ ...filters, owner: value })}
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
                  <form action="/admin" method="get" className="flex min-w-[min(19rem,100%)] max-w-[27rem] flex-1 items-center gap-2 [&>[data-slot=search-field]]:min-w-0 [&>[data-slot=search-field]]:flex-1 [&>button]:shrink-0">
                    {current !== "all" && <input type="hidden" name="status" value={current} />}
                    {reviewDue && <input type="hidden" name="review" value="due" />}
                    {owner !== "all" && <input type="hidden" name="owner" value={owner} />}
                    {!isDefaultSort(sort) && (
                      <>
                        <input type="hidden" name="sort" value={sort.key} />
                        <input type="hidden" name="dir" value={sort.direction} />
                      </>
                    )}
                    <SearchField key={search} aria-label="Search articles" name="q" defaultValue={search} fullWidth>
                      <SearchField.Group>
                        <SearchField.SearchIcon />
                        <SearchField.Input placeholder="Search title or topic" maxLength={120} />
                        <SearchField.ClearButton />
                      </SearchField.Group>
                    </SearchField>
                    <Button type="submit" variant="secondary" size="sm">Search</Button>
                  </form>
                </div>

                {!!entries.length && <MobileSort columns={visibleColumns} active={sort} hrefFor={sortHref} />}
                {entries.length ? (
                  <table className={adminTable.table} aria-label="Articles">
                    <thead className={adminTable.head}>
                      <tr>
                        {visibleColumns.map((column) => (
                          <SortHeader key={column.key} column={column} active={sort} href={sortHref(nextSort(column, sort))} className={column.className} />
                        ))}
                        <th scope="col" className={`${adminTable.column} w-36`}>Actions</th>
                      </tr>
                    </thead>
                    <tbody className={adminTable.body}>
                      {entries.map((article) => {
                        const href = `/admin/articles/${encodeURIComponent(article.slug)}`;
                        const { edited, editorName } = latestArticleEdit(article);
                        return (
                          <tr key={article.slug} className={adminTable.row}>
                            <th scope="row" className={adminTable.name}>
                              <div className="grid gap-[0.2rem]">
                                <Link href={href} className={adminStyles.rowLink} prefetch={false}>
                                  {article.title}
                                </Link>
                                <span className={adminStyles.rowDetail}>
                                  {article.topics.length ? article.topics.map(({ title }) => title).join(" · ") : article.topicTitle}
                                </span>
                                {article.workingDraftUpdated && <span className={adminStyles.rowDetail}>Working draft</span>}
                                {article.ownerName && <span className={adminStyles.rowDetail}>Owner {article.ownerName}</span>}
                                {article.reviewDueOn && (
                                  <span className={adminStyles.rowDetail}>
                                    {article.reviewDue ? "Review due " : "Review on "}
                                    <time dateTime={article.reviewDueOn}>{shortDate.format(new Date(article.reviewDueOn))}</time>
                                  </span>
                                )}
                                {article.lastReviewedAt && (
                                  <span className={adminStyles.rowDetail}>
                                    Reviewed <time dateTime={article.lastReviewedAt.toISOString()}>{siteDate.format(article.lastReviewedAt)}</time>
                                    {showAttribution && article.lastReviewerName && <span className="block">Reviewed by {article.lastReviewerName}</span>}
                                  </span>
                                )}
                              </div>
                            </th>
                            <td data-label="Status" className={adminTable.cell}>
                              <ArticleStatusChips published={article.published} reviewState={article.reviewState} />
                            </td>
                            {showAttribution && (
                              <td data-label="Author" className={adminTable.cell}>
                                {article.authorName ?? <span className={adminStyles.rowDetail}>Not recorded</span>}
                              </td>
                            )}
                            <td data-label="First published" className={`${adminTable.cell} ${sort.key === "published" ? "" : adminTable.phoneHidden}`}>
                              {article.publishedAt
                                ? <time dateTime={article.publishedAt.toISOString()}>{siteDate.format(article.publishedAt)}</time>
                                : <span className={adminStyles.rowDetail}>Not recorded</span>}
                            </td>
                            <td data-label="Last edited" className={adminTable.cell}>
                              <time dateTime={edited.toISOString()}>{siteDate.format(edited)}</time>
                              {showAttribution && (
                                <span className={adminStyles.rowDetail}>{editorName ?? "Editor not recorded"}</span>
                              )}
                            </td>
                            <td className={adminTable.actions}>
                              <div className={adminTable.actionList}>
                                <AdminEditLink href={href} title={article.title} />
                                <MarkReviewed
                                  key={article.reviewToken}
                                  slug={article.slug}
                                  title={article.title}
                                  updatedToken={article.updatedToken}
                                  reviewToken={article.reviewToken}
                                  returnQuery={returnQuery}
                                />
                                {showAttribution && (
                                  <MoveToTrash compact slug={article.slug} title={article.title} updatedToken={article.updatedToken} draftToken={article.workingDraftToken ?? ""} />
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                ) : (
                  <div className={adminStyles.emptyResults}>
                    <p>{search
                      ? "No articles match this search."
                      : reviewDue ? "No matching articles are due for review."
                        : owner !== "all" ? "No articles match this owner filter."
                        : current === "all" ? "No articles yet."
                          : current === "draft" ? "No drafts."
                            : current === "working" ? "No working drafts." : "No published articles."}</p>
                    {search && <Link className={adminStyles.backLink} href={articleListHref({ ...filters, search: "" })} prefetch={false}>Clear search</Link>}
                    {!search && owner !== "all" && <Link className={adminStyles.backLink} href={articleListHref({ ...filters, owner: "all" })} prefetch={false}>Clear owner filter</Link>}
                  </div>
                )}
              </div>
              <ArticleFeedbackReport feedback={feedback} />
            </>
          );
        }}
      />
    </AdminPage>
  );
}
