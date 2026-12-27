"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { auditActor, recordAudit } from "@/lib/admin/audit";
import { readAdminSession } from "@/lib/admin/auth";
import { lockTrashedArticles, purgeLockedArticles } from "@/lib/admin/trash";
import { validateTrashVersion } from "@/lib/admin/validation";
import { log } from "@/lib/log";
import { withTransaction } from "@/lib/postgres";

export type TrashActionState = {
  error?: string;
  /** The session expired or is missing: the administrator can sign in again in another tab and retry. */
  signInRequired?: boolean;
};

const signIn = { error: "Sign in with an editorial account to manage the trash.", signInRequired: true };
const sessionUnavailable = { error: "Your sign-in could not be checked. Try again." };
const staleTrash = { error: "This article was restored, deleted or changed. Reload the page before trying again." };

type Outcome = { failure: TrashActionState } | { slug: string };

function refreshAdmin() {
  revalidatePath("/admin");
  revalidatePath("/admin/trash");
  revalidatePath("/admin/topics");
  revalidatePath("/admin/users");
}

/**
 * Takes an article out of the trash. It comes back unpublished, even if it was published, so an
 * editor or administrator can check it before publishing it again. Administrators only.
 */
export async function restoreArticle(_previous: TrashActionState, form: FormData): Promise<TrashActionState> {
  const session = await readAdminSession();
  if (session === undefined) return sessionUnavailable;
  if (session === null) return signIn;
  if (session.role !== "admin") return { error: "Only administrators can restore articles from the trash." };

  const version = validateTrashVersion(form);
  if (!version) return staleTrash;
  const { slug, deletedToken } = version;

  let outcome: Outcome;
  try {
    outcome = await withTransaction<Outcome>(async (client) => {
      // Topic deletion takes a conflicting lock before checking for article references, so lock
      // the article's topics first, then the slug namespace, then the article, as saves do.
      const { rows: assigned } = await client.query<{ topicSlug: string; primary: boolean }>(
        `SELECT m.topic_slug AS "topicSlug", m.topic_slug = a.topic_slug AS "primary"
         FROM article_topic_memberships m JOIN articles a ON a.slug = m.article_slug
         WHERE m.article_slug = $1 ORDER BY "primary" DESC, m.topic_slug`,
        [slug],
      );
      const { rows: existing } = await client.query<{ slug: string }>(
        "SELECT slug FROM topics WHERE slug = ANY($1::text[]) ORDER BY slug FOR KEY SHARE",
        [assigned.map(({ topicSlug }) => topicSlug)],
      );
      await client.query("SELECT lock_article_slug_namespace()");
      const [article] = await lockTrashedArticles(client, "a.slug = $1", [slug]);
      if (article?.deletedToken !== deletedToken) return { failure: staleTrash };

      // Topic deletion is refused while trashed articles use the topic, so this is a safety net,
      // for example for topics removed with SQL.
      const found = new Set(existing.map(({ slug: topic }) => topic));
      const primary = assigned.find((topic) => topic.primary);
      if (!primary || !found.has(primary.topicSlug)) {
        return {
          failure: {
            error: `This article’s primary topic${primary ? ` “${primary.topicSlug}”` : ""} no longer exists. `
              + "Create a topic with that URL slug, then restore the article.",
          },
        };
      }
      const missing = assigned.filter(({ topicSlug }) => !found.has(topicSlug)).map(({ topicSlug }) => `“${topicSlug}”`);
      if (missing.length) {
        return {
          failure: {
            error: `This article is listed under topics that no longer exist: ${missing.join(", ")}. `
              + "Create topics with those URL slugs, then restore the article.",
          },
        };
      }

      // Advancing updated makes forms opened before the article went to the trash reload first.
      await client.query(
        `UPDATE articles
         SET deleted_at = NULL, deleted_by = NULL, was_published = NULL, published = false,
             updated = GREATEST(statement_timestamp(), updated + interval '1 microsecond')
         WHERE slug = $1`,
        [slug],
      );
      await recordAudit(client, auditActor(session), {
        action: "article.restored",
        entityId: slug,
        entityLabel: article.title,
        details: { wasPublished: article.wasPublished, topics: article.topics, deletedBy: article.deletedBy },
      });
      return { slug };
    });
  } catch (error) {
    log("error", "Restoring the article from the trash failed.", { error });
    return { error: "The article could not be restored. Try again." };
  }
  if ("failure" in outcome) return outcome.failure;

  // The article was not public in the trash and comes back unpublished, so public pages are unchanged.
  refreshAdmin();
  revalidatePath(`/admin/articles/${encodeURIComponent(outcome.slug)}`);
  redirect(`/admin/trash?${new URLSearchParams({ restored: outcome.slug })}`);
}

/**
 * Deletes a trashed article for good, with its history, working draft, redirects, topic
 * memberships and feedback. Administrators only.
 */
export async function purgeArticle(_previous: TrashActionState, form: FormData): Promise<TrashActionState> {
  const session = await readAdminSession();
  if (session === undefined) return sessionUnavailable;
  if (session === null) return signIn;
  if (session.role !== "admin") return { error: "Only administrators can delete articles permanently." };

  const version = validateTrashVersion(form);
  if (!version) return staleTrash;
  const { slug, deletedToken } = version;

  let outcome: Outcome;
  try {
    outcome = await withTransaction<Outcome>(async (client) => {
      await client.query("SELECT lock_article_slug_namespace()");
      const [article] = await lockTrashedArticles(client, "a.slug = $1", [slug]);
      if (article?.deletedToken !== deletedToken) return { failure: staleTrash };
      await purgeLockedArticles(client, auditActor(session), [article]);
      return { slug };
    });
  } catch (error) {
    log("error", "Deleting the article permanently failed.", { error });
    return { error: "The article could not be deleted. Try again." };
  }
  if ("failure" in outcome) return outcome.failure;

  // Trashed articles aren't public, so only the admin pages change.
  refreshAdmin();
  redirect("/admin/trash?purged=1");
}
