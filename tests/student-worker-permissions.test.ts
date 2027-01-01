// What student workers may not do, checked by each action and data loader before it touches the
// database. The database tests (tests-db/review-requests.test.ts) cover the ones that need a form.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { trashArticle, unpublishArticle } from "@/lib/admin/article-actions";
import {
  getAdminArticle,
  listAdminArticles,
  listAdminTopics,
  listArticleOwners,
  listArticleRevisions,
  listRelatedGuideOptions,
} from "@/lib/admin/articles";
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
import { getSynonymGroup, listSynonymGroups } from "@/lib/data/search-synonyms";
import { createSynonymGroup, deleteSynonymGroup, updateSynonymGroup } from "@/lib/admin/synonym-actions";
import { listManagedSiteAlerts } from "@/lib/data/site-alerts";
import { parseActivityFilters } from "@/lib/audit-events";
import { queryRows, withTransaction } from "@/lib/postgres";
import { redirect } from "next/navigation";
import type { ReactElement } from "react";
import ContentTransferPage from "@/app/admin/content-transfer/page";
import AdminUsers from "@/app/admin/users/page";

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
    ["search synonyms", () => listSynonymGroups()],
    ["a search synonym group", () => getSynonymGroup("1")],
  ])("is sent back to the dashboard, with a notice, from %s", async (_name, load) => {
    await expect(load()).rejects.toThrow("redirected");
    expect(redirect).toHaveBeenCalledWith("/admin?denied=page");
    expect(queryRows).not.toHaveBeenCalled();
  });
});

describe("a signed-out visitor", () => {
  // Every role may work on articles, so these loaders check only that someone is signed in.
  it.each([
    ["the article list", () => listAdminArticles()],
    ["an article", () => getAdminArticle("vpn-setup")],
    ["the review owners", () => listArticleOwners("vpn-setup")],
    ["an article's revisions", () => listArticleRevisions("vpn-setup")],
    ["the editor's topics", () => listAdminTopics()],
    ["the related guide options", () => listRelatedGuideOptions()],
  ])("is sent back to the admin sign-in from %s", async (_name, load) => {
    vi.mocked(getAdminSession).mockResolvedValue(null);
    await expect(load()).rejects.toThrow("redirected");
    expect(redirect).toHaveBeenCalledWith("/admin");
    expect(queryRows).not.toHaveBeenCalled();
  });
});

describe("the administrator-only pages", () => {
  // Each page renders through AdminGate, which signs the visitor in and sends a role that can't open
  // the page away (tests/admin-nav.test.tsx); its render prop then checks the role again.
  type Gate = ReactElement<{ render: (session: typeof studentWorker | typeof editor) => Promise<unknown> }>;
  const gateOf = (page: ReactElement<{ children: Gate }>) => page.props.children;
  const editor = { ...studentWorker, id: "e", displayName: "Pat Editor", role: "editor" } as const;

  it.each([
    ["Import and export", ContentTransferPage],
    ["Users", AdminUsers],
  ])("send editors and student workers from %s back to the dashboard", async (_name, Page) => {
    // The page's own check, not its loader's: the loaders would let an administrator through.
    vi.mocked(getAdminSession).mockResolvedValue({ ...studentWorker, role: "admin" });
    vi.mocked(queryRows).mockResolvedValue([]);
    for (const session of [editor, studentWorker]) {
      vi.mocked(redirect).mockClear();
      await expect(gateOf(Page() as ReactElement<{ children: Gate }>).props.render(session), session.role).rejects.toThrow("redirected");
      expect(redirect).toHaveBeenCalledWith("/admin");
    }
    expect(queryRows).not.toHaveBeenCalled();
  });
});

describe("search synonyms", () => {
  const editor = { ...studentWorker, id: "e", displayName: "Pat Editor", role: "editor" } as const;
  const terms = (fields: Record<string, string>) => {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.set(name, value);
    return form;
  };

  it.each([
    ["createSynonymGroup", createSynonymGroup, terms({ terms: "wifi, wireless" })],
    ["updateSynonymGroup", updateSynonymGroup, terms({ id: "1", updatedToken: "5", terms: "wifi, wireless" })],
    ["deleteSynonymGroup", deleteSynonymGroup, terms({ id: "1" })],
  ] as const)("can't be changed by editors or student workers: %s", async (_name, action, form) => {
    for (const session of [editor, studentWorker]) {
      vi.mocked(readAdminSession).mockResolvedValue(session);
      expect(await action({}, form)).toEqual({ error: "Only administrators can manage search synonyms." });
    }
    vi.mocked(readAdminSession).mockResolvedValue(null);
    expect(await action({}, form)).toEqual({
      error: "Sign in with an administrator account to manage search synonyms.", signInRequired: true,
    });
    vi.mocked(readAdminSession).mockResolvedValue(undefined);
    expect(await action({}, form)).toEqual({ error: "Your sign-in could not be checked. Try again." });
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("aren't listed for editors either", async () => {
    vi.mocked(getAdminSession).mockResolvedValue(editor);
    await expect(listSynonymGroups()).rejects.toThrow("redirected");
    expect(queryRows).not.toHaveBeenCalled();
  });
});
