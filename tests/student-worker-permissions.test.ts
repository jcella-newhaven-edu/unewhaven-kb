// What student workers may not do, checked by each action and data loader before it touches the
// database. The database tests (tests-db/review-requests.test.ts) cover the ones that need a form.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { trashArticle, unpublishArticle } from "@/lib/admin/article-actions";
import { getAdminSession, readAdminSession } from "@/lib/admin/auth";
import { markArticleReviewed } from "@/lib/admin/review-actions";
import { returnReviewRequest } from "@/lib/admin/review-request-actions";
import { createTopic, deleteTopic, updateTopic } from "@/lib/admin/topic-actions";
import { listManagedTopics } from "@/lib/admin/topics";
import { purgeArticle, restoreArticle } from "@/lib/admin/trash-actions";
import { listTrashedArticles } from "@/lib/admin/trash";
import { listManagedUsers } from "@/lib/admin/users";
import { listActivity } from "@/lib/data/audit-log";
import { listSearchMisses } from "@/lib/data/search-insights";
import { listManagedSiteAlerts } from "@/lib/data/site-alerts";
import { parseActivityFilters } from "@/lib/audit-events";
import { queryRows, withTransaction } from "@/lib/postgres";
import { redirect } from "next/navigation";

vi.mock("@/lib/admin/auth", () => ({ readAdminSession: vi.fn(), getAdminSession: vi.fn() }));
vi.mock("@/lib/postgres", () => ({ queryRows: vi.fn(), withTransaction: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => {
    throw new Error("redirected");
  }),
  RedirectType: { replace: "replace" },
}));

const studentWorker = { id: "s", displayName: "Sam Student", email: null, role: "student_worker" } as const;

beforeEach(() => {
  vi.mocked(readAdminSession).mockReset().mockResolvedValue(studentWorker);
  vi.mocked(getAdminSession).mockReset().mockResolvedValue(studentWorker);
  vi.mocked(withTransaction).mockReset();
  vi.mocked(queryRows).mockReset();
  vi.mocked(redirect).mockClear();
});

describe("a student worker", () => {
  it.each([
    ["unpublishArticle", unpublishArticle, "Only editors and administrators can unpublish articles."],
    ["markArticleReviewed", markArticleReviewed, "Only editors and administrators can mark articles reviewed."],
    ["returnReviewRequest", returnReviewRequest, "Only editors and administrators can return submissions."],
    ["createTopic", createTopic, "Only editors and administrators can change topics."],
    ["updateTopic", updateTopic, "Only editors and administrators can change topics."],
    ["deleteTopic", deleteTopic, "Only administrators can delete topics."],
    ["trashArticle", trashArticle, "Only administrators can move articles to the trash."],
    ["restoreArticle", restoreArticle, "Only administrators can restore articles from the trash."],
    ["purgeArticle", purgeArticle, "Only administrators can delete articles permanently."],
  ] as const)("can't %s", async (_name, action, error) => {
    expect(await action({}, new FormData())).toEqual({ error });
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it.each([
    ["topics", () => listManagedTopics()],
    ["users", () => listManagedUsers()],
    ["the trash", () => listTrashedArticles()],
    ["activity", () => listActivity(parseActivityFilters({}))],
    ["search insights", () => listSearchMisses()],
    ["service alerts", () => listManagedSiteAlerts()],
  ])("is sent back to the dashboard from %s", async (_name, load) => {
    await expect(load()).rejects.toThrow("redirected");
    expect(redirect).toHaveBeenCalledWith("/admin");
    expect(queryRows).not.toHaveBeenCalled();
  });
});
