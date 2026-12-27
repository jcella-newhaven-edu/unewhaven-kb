import "server-only";
import type { JSONContent } from "@tiptap/core";
import { localArticleImageId } from "./article-media";

const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export type ArticleImageType = "image/png" | "image/jpeg" | "image/gif" | "image/webp";

/** The type a file's first bytes claim. Uploads are then decoded, which checks the rest. */
export function detectArticleImageType(bytes: Buffer): ArticleImageType | null {
  if (bytes.subarray(0, 8).equals(pngSignature)) return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  const signature = bytes.toString("latin1", 0, 6);
  if (signature === "GIF87a" || signature === "GIF89a") return "image/gif";
  if (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}

/**
 * Finds an uploaded image ($1) and whether a published article shows it. $2 is true when the browser
 * already has the bytes. The published check matches the articles_image_sources index from
 * db/schema.sql, so it is an index probe rather than a read of every published body, and it
 * runs once per request.
 *
 * The bytes are normally in the image store. content is returned only for an image uploaded before
 * 0.7.0 that is still in the database, only when published, and only when the browser needs them.
 */
export const articleImageLookupQuery = `WITH shown AS MATERIALIZED (
  SELECT EXISTS (
    SELECT 1 FROM articles a
    WHERE jsonb_path_query_array(a.body, '$.** ? (@.type == "image").attrs.src')
          @> jsonb_build_array('/api/article-images/' || $1::text)
      AND a.published
  ) AS published
)
SELECT i.content_type AS "contentType", shown.published, i.content IS NULL AS stored,
       CASE WHEN shown.published AND NOT $2 THEN i.content END AS content
  FROM article_images i CROSS JOIN shown
 WHERE i.id = $1::uuid`;

export function articleImageIds(body: JSONContent): string[] {
  const ids = new Set<string>();
  const pending = [body];
  while (pending.length) {
    const node = pending.pop();
    if (node?.type === "image") {
      const id = localArticleImageId(node.attrs?.src);
      if (id) ids.add(id);
    }
    if (Array.isArray(node?.content)) {
      for (const child of node.content) pending.push(child);
    }
  }
  return [...ids];
}
