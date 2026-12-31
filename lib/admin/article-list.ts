import { latestArticleEdit, type AdminArticleSummary } from "@/lib/admin/articles";
import { audienceChoices, isArticleAudience, type ArticleAudience } from "@/lib/article-audience";
import { isReviewDue, reviewDueState, type ReviewDueState } from "@/lib/admin/review-due";
import { isAwaitingReview } from "@/lib/admin/review-request";
import { canPublish, type AdminRole } from "@/lib/admin/roles";
import { columnName, compareSortValues, parseSort, type SortColumn, type SortState } from "@/lib/admin/sort";
import type { ArticleViewCounts } from "@/lib/data/article-views";

// The Articles dashboard's list (app/admin/page.tsx): its status tabs, filters, sort and My reviews
// view, worked out from the address. Kept apart from the page so it can be tested without rendering
// it, and so the page is only markup.

// ---------------------------------------------------------------------------------------------
// Status tabs

export const articleStatuses = [
  { value: "all", label: "All articles" },
  { value: "draft", label: "Drafts" },
  { value: "published", label: "Published" },
  { value: "working", label: "Working drafts" },
  // Student workers' submissions, for editors and administrators to publish or return.
  { value: "review", label: "Awaiting review" },
] as const;
export type ArticleStatus = (typeof articleStatuses)[number]["value"];

type StatusFields = Pick<AdminArticleSummary, "published" | "workingDraftUpdated" | "reviewRequest">;

export function matchesStatus(article: StatusFields, status: ArticleStatus) {
  switch (status) {
    case "published": return article.published;
    case "draft": return !article.published;
    case "working": return article.workingDraftUpdated !== null;
    case "review": return isAwaitingReview(article);
    default: return true;
  }
}

/** How many of `articles` each tab shows. */
export function statusCounts(articles: StatusFields[]): Record<ArticleStatus, number> {
  return Object.fromEntries(articleStatuses.map(({ value }) => (
    [value, articles.filter((article) => matchesStatus(article, value)).length]
  ))) as Record<ArticleStatus, number>;
}

// ---------------------------------------------------------------------------------------------
// Sorting

export type ArticleSortKey = "title" | "status" | "author" | "published" | "updated" | "reviewed" | "views";

/** An article as the dashboard sorts it: with its views, or null when they couldn't be loaded. */
export type SortableArticle = AdminArticleSummary & { views?: ArticleViewCounts | null };

export const articleSortValues: Record<ArticleSortKey, (article: SortableArticle) => string | number | null> = {
  title: (article) => article.title,
  status: (article) => Number(article.published),
  author: (article) => article.authorName,
  published: (article) => article.publishedAt?.getTime() ?? null,
  updated: (article) => latestArticleEdit(article).token,
  // An article never reviewed counts as reviewed longest ago, so sorting oldest first puts it at
  // the top, where upkeep starts, rather than at the end as a missing value would be.
  reviewed: (article) => article.lastReviewedAt?.getTime() ?? Number.NEGATIVE_INFINITY,
  // Views in the last 30 days. Unknown counts, when they couldn't be loaded, sort last either way.
  views: (article) => article.views?.total ?? null,
};

// The table's columns, in order. Their widths, and which of them show, come from the table's column
// view (articlesView in app/admin/table-views.ts). Author is for administrators only.
export const articleColumns: SortColumn<ArticleSortKey>[] = [
  { key: "title", label: "Article" },
  { key: "status", label: "Status" },
  { key: "author", label: "Author" },
  { key: "published", label: "First published", initialDirection: "desc" },
  { key: "updated", label: "Last edited", initialDirection: "desc" },
  // Oldest first: the articles that have gone longest without a review.
  { key: "reviewed", label: "Last reviewed", initialDirection: "asc" },
  // Most viewed first. "30 days" goes under "Views", so the narrow column's heading is one word wide.
  { key: "views", label: "Views", detail: "30 days", initialDirection: "desc" },
];

export const defaultArticleSort: SortState<ArticleSortKey> = { key: "updated", direction: "desc" };

export function isDefaultSort(sort: SortState<ArticleSortKey>) {
  return sort.key === defaultArticleSort.key && sort.direction === defaultArticleSort.direction;
}

// ---------------------------------------------------------------------------------------------
// My reviews

/** An article on the dashboard, with whether its review is due on the day the list was read. */
type ReviewFields = Pick<AdminArticleSummary, "ownerId"> & { reviewDue: boolean };

// The query parameters that filter or sort the list. Notices such as ?reviewed=1 aren't filters.
// Mark reviewed keeps these when it sends the editor back to the list.
export const articleFilterParams = ["status", "q", "review", "owner", "audience", "sort", "dir"] as const;

export type ArticleListQuery = Partial<Record<(typeof articleFilterParams)[number], string | string[]>>;

/** Whether the dashboard was opened with no filter or sort in its address. */
export function isPlainVisit(query: ArticleListQuery) {
  return articleFilterParams.every((name) => query[name] === undefined);
}

/** An article whose review is due (today or overdue) and whose review owner is this account. */
export function isMyReview(article: ReviewFields, accountId: string) {
  return article.reviewDue && article.ownerId === accountId;
}

/** How many of `articles` My reviews shows for this account. */
export function myReviewCount(articles: ReviewFields[], accountId: string) {
  return articles.filter((article) => isMyReview(article, accountId)).length;
}

/**
 * My reviews is for editors and administrators, the only review owners. Student workers can't mark
 * an article reviewed, so they never get it, even if a role change left them owning an article.
 */
export function hasMyReviews(role: AdminRole) {
  return canPublish(role);
}

/**
 * Whether a visit opens on My reviews: a plain visit to /admin by an editor or administrator who
 * owns at least one article that is due or overdue. Any filter in the address, including
 * owner=all from turning My reviews off, opens the list as asked instead.
 */
export function opensOnMyReviews({ query, role, count }: {
  query: ArticleListQuery;
  role: AdminRole;
  count: number;
}) {
  return hasMyReviews(role) && count > 0 && isPlainVisit(query);
}

// ---------------------------------------------------------------------------------------------
// Filters and links

export type ArticleFilters = {
  status: ArticleStatus;
  search: string;
  sort: SortState<ArticleSortKey>;
  reviewDue: boolean;
  owner: string;
  /** "all", or the one audience to list: the exact value, unlike the public filter. */
  audience: "all" | ArticleAudience;
};

export type FilterOption = { value: string; label: string };

/**
 * The list's address for these filters. With keepAll, an address that would have no filters says
 * owner=all instead, so it shows every article rather than opening on My reviews again.
 */
export function articleListQuery({ status, search, sort, reviewDue, owner, audience }: ArticleFilters, keepAll: boolean) {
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

export function articleListHref(filters: ArticleFilters, keepAll: boolean) {
  const query = articleListQuery(filters, keepAll);
  return query ? `/admin?${query}` : "/admin";
}

/** The Owner filter's choices. `me` is offered even when they own nothing, for My reviews. */
export function ownerOptions(articles: AdminArticleSummary[], me: { id: string; displayName: string } | null): FilterOption[] {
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
export const audienceOptions: readonly { value: "all" | ArticleAudience; label: string }[] = [{ value: "all", label: "All audiences" }, ...audienceChoices];

// ---------------------------------------------------------------------------------------------
// The list

export type ListedArticle = AdminArticleSummary & {
  reviewState: ReviewDueState;
  reviewDue: boolean;
  /** The article's view counts, or null when they couldn't be loaded. */
  views: ArticleViewCounts | null;
};

export type ArticleList = {
  /** The rows to show, filtered and sorted. */
  entries: ListedArticle[];
  filters: ArticleFilters;
  /** How many articles each status tab would show, with the owner and audience filters applied. */
  counts: Record<ArticleStatus, number>;
  /** How many Due for review would show, with the owner and audience filters applied. */
  reviewCount: number;
  /**
   * Whether My reviews is offered, how many it would show, and whether it's on. The count applies
   * the audience filter, which its link keeps, but not the status tab, like reviewCount.
   */
  myReviewsShown: boolean;
  myCount: number;
  myReviews: boolean;
  owners: FilterOption[];
  selectedOwner: FilterOption;
  selectedAudience: FilterOption;
  /** The columns this person sees; Author is for administrators only. */
  columns: SortColumn<ArticleSortKey>[];
  sortLabel: string;
  /** The list's address with some filters changed. */
  href: (next: Partial<ArticleFilters>) => string;
  /** The list's own query, for actions that come back to it (Mark reviewed). */
  returnQuery: string;
  /** How many of Owner and Audience are set, for the phone Filters button. */
  activeFilters: number;
};

/**
 * The dashboard's list for this address and this person. `views` is null when the counts couldn't
 * be loaded; `now` is one clock for the whole list, so the filter, its count and the chips agree.
 */
export function listArticles({ articles: listed, views, query, session, now }: {
  articles: AdminArticleSummary[];
  views: Map<string, ArticleViewCounts> | null;
  query: ArticleListQuery;
  session: { id: string; displayName: string; role: AdminRole };
  now: Date;
}): ArticleList {
  // No views recorded: the same as noViews in lib/data/article-views.ts, which needs the database.
  const noViews: ArticleViewCounts = { total: 0, recent: 0 };
  const articles: ListedArticle[] = listed.map((article) => {
    const reviewState = reviewDueState(article.reviewDueOn, now);
    return {
      ...article,
      reviewState,
      reviewDue: isReviewDue(reviewState),
      views: views ? views.get(article.slug) ?? noViews : null,
    };
  });
  // My reviews is Owner = me together with Due for review. A plain visit opens on it for someone
  // with reviews due, whatever audience they are, so every link that turns the filters off must say
  // so. The toggle's own count (myCount, below) applies the audience filter.
  const myReviewsShown = hasMyReviews(session.role);
  const myTotal = myReviewsShown ? myReviewCount(articles, session.id) : 0;
  const startOnMyReviews = opensOnMyReviews({ query, role: session.role, count: myTotal });
  const keepAll = myTotal > 0;

  const status = articleStatuses.find(({ value }) => value === query.status)?.value ?? "all";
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
  const columns = articleColumns.filter(({ key }) => key !== "author" || session.role === "admin");
  const sort = parseSort(query, columns, defaultArticleSort);
  const sortColumn = columns.find(({ key }) => key === sort.key);
  const sortLabel = sortColumn ? columnName(sortColumn) : sort.key;
  const filters: ArticleFilters = { status, search, sort, reviewDue, owner, audience };

  const term = search.toLowerCase();
  const inAudience = audience === "all" ? articles : articles.filter((article) => article.audience === audience);
  const owned = inAudience.filter((article) => (
    owner === "all" || (owner === "unassigned" ? !article.ownerAssigned : article.ownerId === owner)
  ));
  const entries = owned.filter((article) => (
    matchesStatus(article, status) && (!reviewDue || article.reviewDue)
    && (!term || [article.title, article.summary, ...article.topics.map((topic) => topic.title), ...article.keywords]
      .some((value) => value.toLowerCase().includes(term)))
  ));
  if (!isDefaultSort(sort)) {
    const value = articleSortValues[sort.key];
    entries.sort((left, right) => compareSortValues(value(left), value(right), sort.direction));
  }

  return {
    entries,
    filters,
    counts: statusCounts(owned),
    reviewCount: owned.filter((article) => article.reviewDue).length,
    myReviewsShown,
    myCount: myReviewsShown ? myReviewCount(inAudience, session.id) : 0,
    myReviews,
    owners,
    selectedOwner,
    selectedAudience,
    columns,
    sortLabel,
    href: (next) => articleListHref({ ...filters, ...next }, keepAll),
    returnQuery: articleListQuery(filters, keepAll),
    activeFilters: Number(owner !== "all") + Number(audience !== "all"),
  };
}

// ---------------------------------------------------------------------------------------------
// The empty list

/** A way out of the filters that emptied the list. */
export type EmptyListAction = { label: string; href: string };

/**
 * What an empty list says, and the links that clear what emptied it. A status tab or the audience
 * filter can hide your reviews, so My reviews doesn't say you have none then, and offers a way out
 * of each first. Show all articles clears every filter, not only My reviews; the sort only orders
 * the list, so it stays.
 */
export function emptyArticleList({ filters, myReviews, href }: Pick<ArticleList, "filters" | "myReviews" | "href">): {
  message: string;
  actions: EmptyListAction[];
} {
  const { search, status, reviewDue, owner, audience } = filters;
  if (search) return { message: "No articles match this search.", actions: [{ label: "Clear search", href: href({ search: "" }) }] };
  if (myReviews) {
    const showAll = { label: "Show all articles", href: href({ status: "all", owner: "all", reviewDue: false, audience: "all" }) };
    const allStatuses = status === "all" ? [] : [{ label: "Show all statuses", href: href({ status: "all" }) }];
    const allAudiences = audience === "all" ? [] : [{ label: "Clear audience filter", href: href({ audience: "all" }) }];
    const message = audience === "all"
      ? status === "all" ? "None of your articles are due for review." : "None of your articles due for review match this status."
      : status === "all" ? "None of your articles due for review have this audience." : "None of your articles due for review match this status and audience.";
    return { message, actions: [...allStatuses, ...allAudiences, showAll] };
  }
  const clearOwner = owner !== "all" ? [{ label: "Clear owner filter", href: href({ owner: "all" }) }] : [];
  const clearAudience = owner === "all" && audience !== "all" ? [{ label: "Clear audience filter", href: href({ audience: "all" }) }] : [];
  const actions = [...clearOwner, ...clearAudience];
  if (reviewDue) return { message: "No matching articles are due for review.", actions };
  if (owner !== "all") return { message: "No articles match this owner filter.", actions };
  if (audience !== "all") return { message: "No articles have this audience.", actions };
  const byStatus: Record<ArticleStatus, string> = {
    all: "No articles yet.",
    draft: "No drafts.",
    published: "No published articles.",
    working: "No working drafts.",
    review: "No changes are awaiting review.",
  };
  return { message: byStatus[status], actions };
}
