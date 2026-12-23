import "server-only";
import { withTransaction } from "@/lib/postgres";

// Matches the image-source indexes in db/migrations/008, so each lookup is an index probe.
function referencedBy(table: string) {
  return `EXISTS (
    SELECT 1 FROM ${table} source
    WHERE jsonb_path_query_array(source.body, '$.** ? (@.type == "image").attrs.src')
          @> jsonb_build_array('/api/article-images/' || i.id::text)
  )`;
}

/** The cleanup query, exported so tests can inspect its plan. */
export const orphanedImagesQuery = `DELETE FROM article_images WHERE id IN (
  SELECT i.id FROM article_images i
  WHERE i.created_at < now() - interval '24 hours'
    AND NOT ${referencedBy("articles")}
    AND NOT ${referencedBy("article_working_drafts")}
    AND NOT ${referencedBy("article_revisions")}
  ORDER BY i.created_at
  LIMIT 100
  FOR UPDATE SKIP LOCKED
)`;

/** Removes a bounded batch of day-old uploads that no article, working draft, or revision uses. Returns how many. */
export async function removeOrphanedImages(): Promise<number> {
  return withTransaction(async (client) => {
    // Give way to content imports, which lock the image table.
    await client.query("SET LOCAL lock_timeout = '2s'");
    await client.query("SET LOCAL statement_timeout = '15s'");
    const { rowCount } = await client.query(orphanedImagesQuery);
    return rowCount ?? 0;
  });
}
