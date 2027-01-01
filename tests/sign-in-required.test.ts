import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createArticle,
  discardWorkingDraft,
  restoreArticleRevision,
  trashArticle,
  unpublishArticle,
  updateArticle,
} from "@/lib/admin/article-actions";
import { getAdminSession, readAdminSession } from "@/lib/admin/auth";
import { markArticleReviewed } from "@/lib/admin/review-actions";
import { returnReviewRequest, withdrawReviewRequest } from "@/lib/admin/review-request-actions";
import { readArticleRevisionText } from "@/lib/admin/revision-actions";
import { createTopic, deleteTopic, updateTopic } from "@/lib/admin/topic-actions";
import { purgeArticle, restoreArticle } from "@/lib/admin/trash-actions";
import { queryRows, withTransaction } from "@/lib/postgres";

vi.mock("@/lib/admin/auth", () => ({ readAdminSession: vi.fn(), getAdminSession: vi.fn() }));
vi.mock("@/lib/postgres", () => ({ queryRows: vi.fn(), withTransaction: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn(), RedirectType: { replace: "replace" } }));

const formActions = {
  createArticle,
  updateArticle,
  unpublishArticle,
  discardWorkingDraft,
  restoreArticleRevision,
  trashArticle,
  restoreArticle,
  purgeArticle,
  markArticleReviewed,
  withdrawReviewRequest,
  returnReviewRequest,
  createTopic,
  updateTopic,
  deleteTopic,
};

beforeEach(() => {
  vi.mocked(readAdminSession).mockReset();
  vi.mocked(getAdminSession).mockReset();
  // So a case that reaches the database fails alone, not every case after it.
  vi.mocked(queryRows).mockReset();
  vi.mocked(withTransaction).mockReset();
});

describe("an expired or missing session", () => {
  // Each names the accounts that can use it: the trash is for administrators, topics for editors and administrators.
  const signInAccount: Partial<Record<keyof typeof formActions, string>> = {
    restoreArticle: "Sign in with an administrator account to manage the trash.",
    purgeArticle: "Sign in with an administrator account to manage the trash.",
    createTopic: "Sign in with an editor or administrator account to change topics.",
    updateTopic: "Sign in with an editor or administrator account to change topics.",
    deleteTopic: "Sign in with an editor or administrator account to change topics.",
  };

  it.each(Object.entries(formActions))("asks %s's form to sign in again", async (name, action) => {
    vi.mocked(readAdminSession).mockResolvedValue(null);
    const result = await action({}, new FormData());
    const message = signInAccount[name as keyof typeof formActions] ?? expect.stringMatching(/^Sign in with an editorial account/);
    expect(result).toEqual({ error: message, signInRequired: true });
    expect(queryRows).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("asks the revision history to sign in again", async () => {
    vi.mocked(getAdminSession).mockResolvedValue(null);
    expect(await readArticleRevisionText("vpn-setup", "1")).toEqual({
      error: "Sign in with an editorial account to view revisions.",
      signInRequired: true,
    });
    expect(queryRows).not.toHaveBeenCalled();
  });

  it.each(Object.entries(formActions))("does not ask %s's form to sign in when the session can't be checked", async (_name, action) => {
    vi.mocked(readAdminSession).mockResolvedValue(undefined);
    const result = await action({}, new FormData());
    expect(result).toEqual({ error: "Your sign-in could not be checked. Try again." });
    expect(queryRows).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it.each([
    ["trashArticle", trashArticle, /^Only administrators can move articles to the trash/],
    ["restoreArticle", restoreArticle, /^Only administrators can restore articles/],
    ["purgeArticle", purgeArticle, /^Only administrators can delete articles permanently/],
    ["deleteTopic", deleteTopic, /^Only administrators can delete/],
  ] as const)(
    "%s keeps its administrator message for a signed-in editor",
    async (_name, action, message) => {
      vi.mocked(readAdminSession).mockResolvedValue({ id: "editor", displayName: "Editor", email: null, role: "editor" });
      const result = await action({}, new FormData());
      expect(result).toEqual({ error: expect.stringMatching(message) });
      expect(withTransaction).not.toHaveBeenCalled();
    },
  );
});
