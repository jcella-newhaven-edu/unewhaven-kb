"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { PoolClient } from "pg";
import { closeRevisionMerge } from "@/lib/admin/article-editorial";
import { auditActor, auditPersonName, recordAudit } from "@/lib/admin/audit";
import { readAdminSession } from "@/lib/admin/auth";
import { canPublish } from "@/lib/admin/roles";
import {
  type ArticleActionState,
  isArticleSlug,
  validateReviewNote,
  validateReviewRequestToken,
} from "@/lib/admin/validation";
import { versionToken } from "@/lib/admin/version-token";
import { log } from "@/lib/log";
import { withTransaction } from "@/lib/postgres";
import { articleInTrash } from "@/lib/trash";

// Student workers submit changes for review from the editor's save (lib/admin/article-actions.ts),
// and editors and administrators approve them by publishing. These are the other two steps:
// withdrawing a submission, and returning it with a note.

const sessionUnavailable = { error: "Your sign-in could not be checked. Try again." };
const signIn = { error: "Sign in with an editorial account to change articles.", signInRequired: true };
const staleRequest = { error: "This submission changed or was withdrawn. Reload the page before trying again." };

type RequestRow = {
  title: string;
  trashed: boolean;
  submittedBy: string | null;
  submitterName: string | null;
  token: string;
  returned: boolean;
};

/** The form's article and request token, or null if either is missing or malformed. */
function requestForm(form: FormData) {
  const slug = form.get("slug");
  const token = validateReviewRequestToken(form);
  return typeof slug === "string" && isArticleSlug(slug) && token ? { slug, token } : null;
}

/**
 * Locks the article and its review request and returns the request, or "trashed" or null. The
 * article row is locked first, as saves lock it, so this queues behind a save in progress.
 */
async function lockRequest(client: PoolClient, slug: string) {
  // The log names the article by the title under review: the working draft's, if it has one.
  const { rows: [article] } = await client.query<{ title: string; trashed: boolean }>(
    `SELECT COALESCE(d.title, a.title) AS title, a.deleted_at IS NOT NULL AS trashed
     FROM articles a LEFT JOIN article_working_drafts d ON d.article_slug = a.slug
     WHERE a.slug = $1 FOR UPDATE OF a`,
    [slug],
  );
  if (!article) return null;
  if (article.trashed) return "trashed" as const;
  const { rows: [request] } = await client.query<Omit<RequestRow, "title" | "trashed">>(
    `SELECT r.submitted_by::text AS "submittedBy", submitter.display_name AS "submitterName",
            ${versionToken("COALESCE(r.returned_at, r.submitted_at)")} AS token,
            r.returned_at IS NOT NULL AS returned
     FROM article_review_requests r LEFT JOIN admin_accounts submitter ON submitter.id = r.submitted_by
     WHERE r.article_slug = $1 FOR UPDATE OF r`,
    [slug],
  );
  return request ? { ...article, ...request } : null;
}

function finish(slug: string, notice: string): never {
  revalidatePath("/admin");
  const editPath = `/admin/articles/${encodeURIComponent(slug)}`;
  revalidatePath(editPath);
  redirect(`${editPath}?saved=${notice}`);
}

/**
 * Withdraws a submission, awaiting review or returned, so the article is a plain draft again. Only
 * the student worker who submitted it can; editors and administrators return it instead.
 */
export async function withdrawReviewRequest(_previous: ArticleActionState, form: FormData): Promise<ArticleActionState> {
  const session = await readAdminSession();
  if (session === undefined) return sessionUnavailable;
  if (!session) return signIn;
  const fields = requestForm(form);
  if (!fields) return staleRequest;

  try {
    const failure = await withTransaction(async (client): Promise<ArticleActionState | null> => {
      const request = await lockRequest(client, fields.slug);
      if (request === "trashed") return { error: articleInTrash };
      if (!request || request.token !== fields.token) return staleRequest;
      if (request.submittedBy !== session.id) {
        return { error: "Only the person who submitted these changes can withdraw them." };
      }
      await client.query("DELETE FROM article_review_requests WHERE article_slug = $1", [fields.slug]);
      await recordAudit(client, auditActor(session), {
        action: "article.review_withdrawn",
        entityId: fields.slug,
        entityLabel: request.title,
        details: { returned: request.returned },
      });
      return null;
    });
    if (failure) return failure;
  } catch (error) {
    log("error", "Withdrawing the review request failed.", { error });
    return { error: "The submission could not be withdrawn. Try again." };
  }
  finish(fields.slug, "withdrawn");
}

/**
 * Returns a submission awaiting review with a note saying what to change. The article isn't
 * published; the note is shown in the editor until the student worker submits again, withdraws,
 * or the working draft is discarded. The audit log records the note's length, not its text.
 */
export async function returnReviewRequest(_previous: ArticleActionState, form: FormData): Promise<ArticleActionState> {
  const session = await readAdminSession();
  if (session === undefined) return sessionUnavailable;
  if (!session) return signIn;
  if (!canPublish(session.role)) return { error: "Only editors and administrators can return submissions." };
  const fields = requestForm(form);
  if (!fields) return staleRequest;
  const note = validateReviewNote(form);
  if ("fieldErrors" in note) return note;

  try {
    const failure = await withTransaction(async (client): Promise<ArticleActionState | null> => {
      const request = await lockRequest(client, fields.slug);
      if (request === "trashed") return { error: articleInTrash };
      if (!request || request.token !== fields.token) return staleRequest;
      if (request.returned) return { error: "These changes were already returned. Reload the page." };
      await client.query(
        `UPDATE article_review_requests
         SET returned_by = $2, return_note = $3,
             returned_at = GREATEST(statement_timestamp(), submitted_at + interval '1 microsecond')
         WHERE article_slug = $1`,
        [fields.slug, session.id, note.data],
      );
      // Keep the version returned in Revision history as it was: the student worker's next save starts a new revision.
      await closeRevisionMerge(client, fields.slug);
      await recordAudit(client, auditActor(session), {
        action: "article.review_returned",
        entityId: fields.slug,
        entityLabel: request.title,
        details: { submittedBy: auditPersonName(request.submitterName), noteLength: note.data.length },
      });
      return null;
    });
    if (failure) return failure;
  } catch (error) {
    log("error", "Returning the review request failed.", { error });
    return { error: "The submission could not be returned. Try again." };
  }
  finish(fields.slug, "returned");
}
