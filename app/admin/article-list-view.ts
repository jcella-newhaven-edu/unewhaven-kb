import { latestArticleEdit, type AdminArticleSummary } from "@/lib/admin/articles";
import type { AdminRole } from "@/lib/admin/roles";
import { canPublish } from "@/lib/admin/roles";
import type { ArticleViewCounts } from "@/lib/data/article-views";

// The Articles dashboard's sort columns and its My reviews view: kept apart from the page so they
// can be tested without rendering it.

export type ArticleSortKey = "title" | "status" | "author" | "published" | "updated" | "reviewed" | "views";

/** An article as the dashboard sorts it: with its views, or null when they couldn't be loaded. */
export type SortableArticle = AdminArticleSummary & { views?: ArticleViewCounts | null };

/** An article on the dashboard, with whether its review is due on the day the list was read. */
type ListedArticle = AdminArticleSummary & { reviewDue: boolean };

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

// The query parameters that filter or sort the list. Notices such as ?reviewed=1 aren't filters.
const filterParams = ["status", "q", "review", "owner", "audience", "sort", "dir"] as const;

/** Whether the dashboard was opened with no filter or sort in its address. */
export function isPlainVisit(query: Partial<Record<(typeof filterParams)[number], string | string[]>>) {
  return filterParams.every((name) => query[name] === undefined);
}

/** An article whose review is due (today or overdue) and whose review owner is this account. */
export function isMyReview(article: Pick<ListedArticle, "ownerId" | "reviewDue">, accountId: string) {
  return article.reviewDue && article.ownerId === accountId;
}

/** How many of `articles` My reviews shows for this account. */
export function myReviewCount(articles: Pick<ListedArticle, "ownerId" | "reviewDue">[], accountId: string) {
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
  query: Parameters<typeof isPlainVisit>[0];
  role: AdminRole;
  count: number;
}) {
  return hasMyReviews(role) && count > 0 && isPlainVisit(query);
}
