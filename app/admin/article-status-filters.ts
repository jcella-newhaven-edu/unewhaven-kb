import type { AdminArticleSummary } from "@/lib/admin/articles";
import { isAwaitingReview } from "@/lib/admin/review-request";

// The Articles page's status tabs, which filter the list and count what each would show.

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
