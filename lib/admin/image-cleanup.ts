import "server-only";
import type { JSONContent } from "@tiptap/core";
import type { ClientBase } from "pg";
import { isArticleImageId } from "@/lib/article-media";
import { articleImageIds } from "@/lib/article-media-server";
import { withTransaction } from "@/lib/postgres";
import { recordAudit } from "./audit";

// Uploaded images are kept safe in two halves: a save locks the images its body uses
// (lockArticleImages), and cleanup skips locked rows and checks again before deleting
// (removeOrphanedImages), so it never removes an image a save still needs.

export const missingImageError = "An uploaded image is no longer available. Remove it and upload it again.";

/**
 * Locks the uploaded images a body uses until the transaction ends and returns the IDs of any that
 * no longer exist. Call it inside the save's transaction: image cleanup skips locked rows, so it
 * can't delete an image while a save that uses it is still in flight.
 */
export async function lockArticleImages(client: ClientBase, body: JSONContent): Promise<string[]> {
  const ids = articleImageIds(body);
  if (!ids.length) return [];
  const { rows } = await client.query<{ id: string }>(
    "SELECT id::text FROM article_images WHERE id = ANY($1::uuid[]) ORDER BY id FOR KEY SHARE",
    [ids.filter(isArticleImageId)],
  );
  const found = new Set(rows.map(({ id }) => id));
  return ids.filter((id) => !found.has(id));
}

// Matches the image-source indexes in db/schema.sql, so each lookup is an index probe.
function referencedBy(table: string) {
  return `EXISTS (
    SELECT 1 FROM ${table} source
    WHERE jsonb_path_query_array(source.body, '$.** ? (@.type == "image").attrs.src')
          @> jsonb_build_array('/api/article-images/' || i.id::text)
  )`;
}

const unreferenced = `NOT ${referencedBy("articles")}
    AND NOT ${referencedBy("article_working_drafts")}
    AND NOT ${referencedBy("article_revisions")}`;

/** Locks a batch of day-old uploads that look unused, skipping any a save in progress holds. */
export const orphanCandidatesQuery = `SELECT i.id::text FROM article_images i
  WHERE i.created_at < now() - interval '24 hours'
    AND ${unreferenced}
  ORDER BY i.created_at
  LIMIT 100
  FOR UPDATE SKIP LOCKED`;

// A separate statement takes a fresh snapshot, so it sees a save that committed after the candidates
// were read but before they were locked. Saves still in flight wait on the lock and then find the image gone.
export const deleteOrphansQuery = `DELETE FROM article_images i
  WHERE i.id = ANY($1::uuid[])
    AND ${unreferenced}`;

/** Removes a bounded batch of day-old uploads that no article, working draft, or revision uses. Returns how many. */
export async function removeOrphanedImages(): Promise<number> {
  return withTransaction(async (client) => {
    // Give way to content imports, which lock the image table.
    await client.query("SET LOCAL lock_timeout = '2s'");
    await client.query("SET LOCAL statement_timeout = '15s'");
    // Take the delete's table lock first, so an import in progress makes cleanup stop here.
    await client.query("LOCK TABLE article_images IN ROW EXCLUSIVE MODE");
    const { rows } = await client.query<{ id: string }>(orphanCandidatesQuery);
    if (!rows.length) return 0;
    const { rowCount } = await client.query(deleteOrphansQuery, [rows.map(({ id }) => id)]);
    const removed = rowCount ?? 0;
    // The app removes these itself, so the event has no person.
    if (removed) await recordAudit(client, null, { action: "image.cleanup", details: { removed } });
    return removed;
  });
}
