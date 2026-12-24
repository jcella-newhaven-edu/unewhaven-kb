import "server-only";
import type { JSONContent } from "@tiptap/core";
import type { ClientBase } from "pg";
import { isArticleImageId } from "@/lib/article-media";
import { articleImageIds } from "@/lib/article-media-server";

export const missingImageError = "An uploaded image is no longer available. Remove it and upload it again.";

/**
 * Locks the uploaded images a body uses until the transaction ends and returns the IDs of any that
 * no longer exist. Call it inside the save's transaction: image cleanup skips locked rows, so it
 * can't delete an image while a save that uses it is still in flight.
 */
export async function lockArticleImages(client: ClientBase, body: JSONContent | readonly string[]): Promise<string[]> {
  const ids = Array.isArray(body) ? [...new Set(body as readonly string[])] : articleImageIds(body as JSONContent);
  if (!ids.length) return [];
  const { rows } = await client.query<{ id: string }>(
    "SELECT id::text FROM article_images WHERE id = ANY($1::uuid[]) ORDER BY id FOR KEY SHARE",
    [ids.filter(isArticleImageId)],
  );
  const found = new Set(rows.map(({ id }) => id));
  return ids.filter((id) => !found.has(id));
}
