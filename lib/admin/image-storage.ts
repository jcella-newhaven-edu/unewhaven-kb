import "server-only";
import { articleImageStore } from "@/lib/article-image-store";
import { log } from "@/lib/log";
import { queryRows, withTransaction } from "@/lib/postgres";

// Keeps the image store (lib/article-image-store.ts) in step with the article_images rows:
// - removeImageFiles removes the files of images whose rows are gone;
// - sweepOrphanedImageFiles finds day-old files that no row describes, left by an upload or import
//   that failed after writing its file, or by a crash.
//
// A file is written before its row is inserted, and removed only after its row is deleted, so a row
// never lacks its file. Removal checks for a row under a SHARE lock on article_images, which waits
// for any upload or import in progress, so it can't remove a file that one has just written for a
// row it is about to commit.

const day = 24 * 60 * 60 * 1000;
/** Files checked against the database per query, and removed per sweep at most. */
const sweepBatch = 1000;
const sweepLimit = 500;

/**
 * Removes the stored files of these images, except any that a row describes again by now. With
 * olderThan, also keeps files written since then. Returns how many it removed.
 */
export async function removeImageFiles(ids: readonly string[], { olderThan }: { olderThan?: Date } = {}): Promise<number> {
  if (!ids.length) return 0;
  const store = articleImageStore();
  return withTransaction(async (client) => {
    await client.query("SET LOCAL lock_timeout = '2s'");
    await client.query("LOCK TABLE article_images IN SHARE MODE");
    const { rows } = await client.query<{ id: string }>(
      "SELECT id::text FROM article_images WHERE id = ANY($1::uuid[])",
      [ids],
    );
    const described = new Set(rows.map(({ id }) => id));
    const removable: string[] = [];
    for (const id of ids) {
      if (described.has(id)) continue;
      if (olderThan) {
        const modified = await store.modifiedAt(id);
        if (!modified || modified >= olderThan) continue;
      }
      removable.push(id);
    }
    await store.remove(removable);
    return removable.length;
  });
}

/**
 * Removes a bounded number of files that have no article_images row and were written more than a
 * day ago, and partial writes as old. The day gives an upload or import time to insert its row.
 * Skipped while the table is empty. Returns how many files it removed.
 */
export async function sweepOrphanedImageFiles(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - day);
  const store = articleImageStore();
  const partial = await store.removeStaleTemporaryFiles(cutoff);

  // A database with no images at all is most likely new and waiting for a restore, such as during a
  // PostgreSQL upgrade, with the image volume still attached. Sweeping then would delete every file.
  const [{ any }] = await queryRows<{ any: boolean }>("SELECT EXISTS (SELECT 1 FROM article_images) AS any");
  if (!any) {
    log("warn", "Skipped sweeping the article image store: the database has no images yet.");
    return partial;
  }

  const orphans: string[] = [];
  let batch: string[] = [];
  const check = async () => {
    const rows = await queryRows<{ id: string }>("SELECT id::text FROM article_images WHERE id = ANY($1::uuid[])", [batch]);
    const described = new Set(rows.map(({ id }) => id));
    orphans.push(...batch.filter((id) => !described.has(id)));
    batch = [];
  };
  for await (const { id, modified } of store.list()) {
    if (modified >= cutoff) continue;
    batch.push(id);
    if (batch.length >= sweepBatch) {
      await check();
      if (orphans.length >= sweepLimit) break;
    }
  }
  if (batch.length && orphans.length < sweepLimit) await check();
  return partial + await removeImageFiles(orphans.slice(0, sweepLimit), { olderThan: cutoff });
}
