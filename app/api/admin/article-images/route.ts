import { after } from "next/server";
import { getAdminSession, isAdminOrigin } from "@/lib/admin/auth";
import { articleImageMaxBytes } from "@/lib/article-media";
import { detectArticleImageType } from "@/lib/article-media-server";
import { queryRows, withTransaction } from "@/lib/postgres";
import { readBoundedBody } from "@/lib/request-body";

const requestLimit = articleImageMaxBytes + 16 * 1024;

// Matches the image-source indexes in db/migrations/008, so each lookup is an index probe.
function referencedBy(table: string) {
  return `EXISTS (
    SELECT 1 FROM ${table} source
    WHERE jsonb_path_query_array(source.body, '$.** ? (@.type == "image").attrs.src')
          @> jsonb_build_array('/api/article-images/' || i.id::text)
  )`;
}

/** Removes a bounded batch of day-old uploads that no article, working draft, or revision uses. */
async function removeOrphanedImages() {
  try {
    await withTransaction(async (client) => {
      // Give way to content imports, which lock the image table.
      await client.query("SET LOCAL lock_timeout = '2s'");
      await client.query("SET LOCAL statement_timeout = '15s'");
      const { rowCount } = await client.query(
        `DELETE FROM article_images WHERE id IN (
           SELECT i.id FROM article_images i
           WHERE i.created_at < now() - interval '24 hours'
             AND NOT ${referencedBy("articles")}
             AND NOT ${referencedBy("article_working_drafts")}
             AND NOT ${referencedBy("article_revisions")}
           ORDER BY i.created_at
           LIMIT 100
           FOR UPDATE SKIP LOCKED
         )`,
      );
      if (rowCount) console.info(`Removed ${rowCount} unused article images.`);
    });
  } catch (error) {
    console.error("Unused article image cleanup failed.", error);
  }
}

export async function POST(request: Request) {
  if (!isAdminOrigin(request) || !await getAdminSession()) {
    return Response.json({ error: "Sign in with an editorial account to upload images." }, { status: 403 });
  }

  if (Number(request.headers.get("content-length")) > requestLimit) {
    return Response.json({ error: "Upload an image up to 5 MB." }, { status: 413 });
  }
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data;")) {
    return Response.json({ error: "Choose an image to upload." }, { status: 400 });
  }

  let upload: FormData | null;
  try {
    const body = await readBoundedBody(request, requestLimit);
    upload = body && await new Response(body, { headers: { "Content-Type": contentType } }).formData();
  } catch {
    return Response.json({ error: "The image upload could not be read." }, { status: 400 });
  }
  if (!upload) return Response.json({ error: "Upload an image up to 5 MB." }, { status: 413 });

  const images = upload.getAll("image");
  const [image] = images;
  if (images.length !== 1 || !(image instanceof File) || image.size === 0 || image.size > articleImageMaxBytes) {
    return Response.json({ error: "Choose one image up to 5 MB." }, { status: 400 });
  }
  const bytes = Buffer.from(await image.arrayBuffer());
  const type = detectArticleImageType(bytes);
  if (!type) return Response.json({ error: "Use a PNG, JPEG, GIF, or WebP image." }, { status: 415 });

  let saved: { id: string };
  try {
    [saved] = await queryRows<{ id: string }>(
      "INSERT INTO article_images (content_type, content) VALUES ($1, $2) RETURNING id",
      [type, bytes],
    );
  } catch (error) {
    console.error("Article image upload failed.", error);
    return Response.json({ error: "The image could not be uploaded. Try again." }, { status: 500 });
  }

  // Clean up after the response so a cleanup problem never affects the upload.
  after(removeOrphanedImages);
  return Response.json({ src: `/api/article-images/${saved.id}` }, { status: 201 });
}
