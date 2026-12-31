import "server-only";
import { redirect } from "next/navigation";
import type { PoolClient } from "pg";
import { getAdminSession } from "@/lib/admin/auth";
import { versionToken } from "@/lib/admin/version-token";
import { log } from "@/lib/log";
import { queryRows, withTransaction } from "@/lib/postgres";
import { TRASH_PURGE_BATCH, TRASH_RETENTION_DAYS } from "@/lib/trash";
import { recordAudit, type AuditActor } from "./audit";

export type TrashedArticle = {
  slug: string;
  title: string;
  topicTitle: string;
  wasPublished: boolean;
  deletedAt: Date;
  /** The optimistic-lock token for Restore and Delete permanently: deleted_at, to the microsecond. */
  deletedToken: string;
  deletedByName: string | null;
};

const deletedToken = versionToken("a.deleted_at");

/** What an "article.purged" event keeps: no body, only enough to know what was removed. */
type PurgeSnapshot = {
  slug: string;
  title: string;
  topics: string[];
  wasPublished: boolean;
  deletedAt: Date;
  deletedToken: string;
  deletedBy: string | null;
};

const snapshotFields = `a.slug, a.title, a.was_published AS "wasPublished", a.deleted_at AS "deletedAt",
  ${deletedToken} AS "deletedToken", deleter.display_name AS "deletedBy",
  ARRAY(
    SELECT m.topic_slug FROM article_topic_memberships m WHERE m.article_slug = a.slug
    ORDER BY (m.topic_slug = a.topic_slug) DESC, m.topic_slug
  ) AS topics`;

/**
 * Locks trashed articles matching `condition` and returns what their purge events keep. Call after
 * lock_article_slug_namespace(), the order article changes and imports use.
 */
export async function lockTrashedArticles(
  client: PoolClient,
  condition: string,
  values: unknown[],
  { skipLocked = false, limit }: { skipLocked?: boolean; limit?: number } = {},
) {
  const { rows } = await client.query<PurgeSnapshot>(
    `SELECT ${snapshotFields}
     FROM articles a LEFT JOIN admin_accounts deleter ON deleter.id = a.deleted_by
     WHERE a.deleted_at IS NOT NULL AND (${condition})
     ORDER BY a.deleted_at, a.slug
     ${limit ? `LIMIT ${Math.trunc(limit)}` : ""}
     FOR UPDATE OF a${skipLocked ? " SKIP LOCKED" : ""}`,
    values,
  );
  return rows;
}

/**
 * Deletes locked trashed articles for good, with what cascades from them (revisions, working
 * drafts, redirects, topic memberships, feedback), and records one "article.purged" event each.
 * `actor` is null when the app removes them itself after TRASH_RETENTION_DAYS.
 */
export async function purgeLockedArticles(client: PoolClient, actor: AuditActor, articles: PurgeSnapshot[]) {
  if (!articles.length) return;
  await client.query("DELETE FROM articles WHERE slug = ANY($1::text[]) AND deleted_at IS NOT NULL", [
    articles.map(({ slug }) => slug),
  ]);
  for (const article of articles) {
    await recordAudit(client, actor, {
      action: "article.purged",
      entityId: article.slug,
      entityLabel: article.title,
      details: {
        slug: article.slug,
        title: article.title,
        topics: article.topics,
        wasPublished: article.wasPublished,
        deletedAt: article.deletedAt,
        deletedBy: article.deletedBy,
        automatic: actor === null,
      },
    });
  }
}

/**
 * Deletes, for good, a batch of articles that have been in the trash for more than
 * TRASH_RETENTION_DAYS days. Runs when an administrator opens Trash or moves an article there,
 * never on public pages. Skips rows another change holds and gives up quickly if an import has
 * the tables locked; the next run picks up what is left. Returns how many it removed.
 */
export async function purgeExpiredTrash(): Promise<number> {
  return withTransaction(async (client) => {
    await client.query("SET LOCAL lock_timeout = '2s'");
    await client.query("SET LOCAL statement_timeout = '15s'");
    await client.query("SELECT lock_article_slug_namespace()");
    const expired = await lockTrashedArticles(
      client,
      "a.deleted_at < statement_timestamp() - make_interval(days => $1)",
      [TRASH_RETENTION_DAYS],
      { skipLocked: true, limit: TRASH_PURGE_BATCH },
    );
    await purgeLockedArticles(client, null, expired);
    return expired.length;
  });
}

/**
 * The articles in the trash, most recently trashed first. Administrators only: editors, including
 * student workers, are sent back to the dashboard whatever the navigation shows. Reading it first
 * removes articles whose time in the trash is up.
 */
export async function listTrashedArticles(): Promise<TrashedArticle[]> {
  const session = await getAdminSession();
  if (session?.role !== "admin") redirect("/admin");

  try {
    await purgeExpiredTrash();
  } catch (error) {
    // Showing the trash matters more; the next visit tries again.
    log("error", "Expired articles in the trash could not be deleted.", { error });
  }

  return queryRows<TrashedArticle>(
    `SELECT a.slug, a.title, COALESCE(t.title, a.topic_slug) AS "topicTitle", a.was_published AS "wasPublished",
            a.deleted_at AS "deletedAt", ${deletedToken} AS "deletedToken", deleter.display_name AS "deletedByName"
     FROM articles a
     LEFT JOIN topics t ON t.slug = a.topic_slug
     LEFT JOIN admin_accounts viewer ON viewer.id = $1
     LEFT JOIN admin_accounts deleter ON deleter.id = a.deleted_by AND deleter.tenant_id = viewer.tenant_id
     WHERE a.deleted_at IS NOT NULL
     ORDER BY a.deleted_at DESC, a.slug`,
    [session.id],
  );
}
