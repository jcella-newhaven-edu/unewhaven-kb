"use server";

import { redirect, RedirectType } from "next/navigation";
import { auditActor, recordAudit } from "@/lib/admin/audit";
import { readAdminSession } from "@/lib/admin/auth";
import { canPublish } from "@/lib/admin/roles";
import {
  type ArticleActionState,
  validateArticleReviewToken,
  validateArticleVersion,
  validReviewDate,
} from "@/lib/admin/validation";
import { log } from "@/lib/log";
import { withTransaction } from "@/lib/postgres";
import { articleInTrash } from "@/lib/trash";

const filters = ["status", "q", "review", "owner", "sort", "dir"];
const sessionUnavailable = { error: "Your sign-in could not be checked. Try again." };
const signIn = { error: "Sign in with an editorial account to review articles.", signInRequired: true };

export async function markArticleReviewed(
  _previous: ArticleActionState,
  form: FormData,
): Promise<ArticleActionState> {
  const session = await readAdminSession();
  if (session === undefined) return sessionUnavailable;
  if (!session) return signIn;
  if (!canPublish(session.role)) return { error: "Only editors and administrators can mark articles reviewed." };

  const version = validateArticleVersion(form);
  const reviewToken = validateArticleReviewToken(form);
  if ("fieldErrors" in version || reviewToken === null) {
    return { error: "Reload this page before marking the article reviewed." };
  }

  const dates = form.getAll("reviewDueOn");
  const [dueOn] = dates;
  if (dates.length !== 1 || typeof dueOn !== "string" || (dueOn !== "" && !validReviewDate(dueOn))) {
    return { fieldErrors: { reviewDueOn: "Enter a valid review date." } };
  }

  const { slug, updatedToken } = version.data;
  try {
    const recorded = await withTransaction(async (client): Promise<boolean | "trashed"> => {
      // The previous due date, read under the row lock the update then takes over.
      const { rows: [before] } = await client.query<{ title: string; reviewDueOn: string | null; trashed: boolean; current: boolean }>(
        `SELECT title, to_char(review_due_on, 'YYYY-MM-DD') AS "reviewDueOn", deleted_at IS NOT NULL AS trashed,
                to_char(updated AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') = $2
                  AND review_version = $3::bigint AS current
         FROM articles WHERE slug = $1
         FOR UPDATE`,
        [slug, updatedToken, reviewToken],
      );
      if (before?.trashed) return "trashed";
      if (!before?.current) return false;
      const { rowCount } = await client.query(
        `UPDATE articles a
         SET review_due_on = $4::date,
             last_reviewed_at = GREATEST(statement_timestamp(), a.last_reviewed_at + interval '1 microsecond'),
             last_reviewer_id = reviewer.id
         FROM admin_accounts reviewer
         WHERE a.slug = $1 AND to_char(a.updated AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') = $2
           AND a.review_version = $3::bigint AND reviewer.id = $5 AND reviewer.role = $6`,
        [slug, updatedToken, reviewToken, dueOn || null, session.id, session.role],
      );
      if (rowCount !== 1) return false;
      await recordAudit(client, auditActor(session), {
        action: "article.reviewed",
        entityId: slug,
        entityLabel: before.title,
        details: { reviewDueOn: { from: before.reviewDueOn, to: dueOn || null } },
      });
      return true;
    });
    if (recorded === "trashed") return { error: articleInTrash };
    if (!recorded) return { error: "This article or its review schedule changed. Reload the page and try again." };
  } catch (error) {
    log("error", "Recording the article review failed.", { error });
    return { error: "The review could not be recorded. Try again." };
  }

  const returnQuery = form.get("returnQuery");
  const current = new URLSearchParams(typeof returnQuery === "string" ? returnQuery.slice(0, 2048) : "");
  const next = new URLSearchParams({ reviewed: "1" });
  for (const filter of filters) {
    const value = current.get(filter);
    if (value) next.set(filter, value);
  }
  redirect(`/admin?${next}`, RedirectType.replace);
}
