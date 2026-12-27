import "server-only";
import type { JSONContent } from "@tiptap/core";
import type { ClientBase } from "pg";
import { articleImageDirectory, articleImageStore } from "@/lib/article-image-store";
import { isArticleImageId } from "@/lib/article-media";
import { articleImageIds } from "@/lib/article-media-server";
import { log } from "@/lib/log";
import { withTransaction } from "@/lib/postgres";
import { recordAudit } from "./audit";
import { legacyImagesRemain, moveLegacyImagesToStore, removeImageFiles, sweepOrphanedImageFiles } from "./image-storage";

// Uploaded images are kept safe in two halves: a save locks the images its body uses
// (lockArticleImages), and cleanup skips locked rows and checks again before deleting
// (removeOrphanedImages), so it never removes an image a save still needs. An image's file is
// removed only after its row's deletion commits (lib/admin/image-storage.ts).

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
    AND ${unreferenced}
  RETURNING i.id::text`;

/**
 * Removes a bounded batch of day-old uploads that no article, working draft, or revision uses, and
 * then their files. Returns how many.
 */
export async function removeOrphanedImages(): Promise<number> {
  const removed = await withTransaction(async (client) => {
    // Give way to content imports, which lock the image table.
    await client.query("SET LOCAL lock_timeout = '2s'");
    await client.query("SET LOCAL statement_timeout = '15s'");
    // Take the delete's table lock first, so an import in progress makes cleanup stop here.
    await client.query("LOCK TABLE article_images IN ROW EXCLUSIVE MODE");
    const { rows } = await client.query<{ id: string }>(orphanCandidatesQuery);
    if (!rows.length) return [];
    const { rows: deleted } = await client.query<{ id: string }>(deleteOrphansQuery, [rows.map(({ id }) => id)]);
    // The app removes these itself, so the event has no person.
    if (deleted.length) await recordAudit(client, null, { action: "image.cleanup", details: { removed: deleted.length } });
    return deleted.map(({ id }) => id);
  });
  // Only once the rows are gone for good: a rolled-back delete must still find its files.
  try {
    await removeImageFiles(removed);
  } catch (error) {
    log("warn", "Unused article image files were left for the next sweep.", { error });
  }
  return removed.length;
}

type MaintenanceState = { legacyMoved: boolean; sweptAt: number; running?: Promise<void> };
const globalForImages = globalThis as typeof globalThis & { knowledgeBaseImageMaintenance?: MaintenanceState };
const maintenance = (globalForImages.knowledgeBaseImageMaintenance ??= { legacyMoved: false, sweptAt: 0 });
/** The file sweep reads the whole image directory, so it runs at most this often per process. */
const sweepInterval = 60 * 60 * 1000;

async function step<Result>(failure: string, run: () => Promise<Result>): Promise<Result | null> {
  try {
    return await run();
  } catch (error) {
    log("error", failure, { error });
    return null;
  }
}

async function maintain(startup: boolean) {
  const writable = startup
    ? await step("The article image store can't be written to.", () => articleImageStore().checkWritable()) !== null
    : true;
  let moved: number | null = 0;
  if (!maintenance.legacyMoved) {
    moved = await step("Moving article images to the image store failed.", moveLegacyImagesToStore);
    const remain = await step("Checking for article images still in the database failed.", legacyImagesRemain);
    if (remain === false) maintenance.legacyMoved = true;
  }
  const removed = await step("Unused article image cleanup failed.", removeOrphanedImages);
  let files: number | null = 0;
  if (startup || Date.now() - maintenance.sweptAt >= sweepInterval) {
    maintenance.sweptAt = Date.now();
    files = await step("Sweeping the article image store failed.", () => sweepOrphanedImageFiles());
  }

  if (startup) {
    // One line per start, so a deploy can confirm where images are stored and that the move finished.
    log("info", "Checked the article image store.", {
      directory: articleImageDirectory(),
      writable,
      moved,
      movingDone: maintenance.legacyMoved,
      removedImages: removed,
      removedFiles: files,
    });
  } else {
    if (moved) log("info", "Moved article images to the image store.", { moved });
    if (removed) log("info", "Removed unused article images.", { removed });
    if (files) log("info", "Removed article image files that no image uses.", { removed: files });
  }
}

/**
 * Moves any images still in the database to the store, removes unused images, and sweeps the store
 * for files no row describes. Runs at server start and after each upload; one run at a time per
 * process. Never throws: each failure is logged and the next run tries again.
 */
export function runImageMaintenance({ startup = false } = {}): Promise<void> {
  maintenance.running ??= maintain(startup).finally(() => {
    maintenance.running = undefined;
  });
  return maintenance.running;
}
