import { unstable_rethrow } from "next/navigation";
import { getAdminSession } from "@/lib/admin/auth";
import { articleImageStore } from "@/lib/article-image-store";
import { isArticleImageId } from "@/lib/article-media";
import { articleImageLookupQuery } from "@/lib/article-media-server";
import { queryRows } from "@/lib/postgres";
import { throttledLog } from "@/lib/throttled-log";

const privateHeaders = { "Cache-Control": "private, no-store" };
// Caches must check each use, which costs a 304 at most, so unpublishing an image takes effect at once.
const publicHeaders = { "Cache-Control": "public, no-cache" };
const contentHeaders = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; sandbox; frame-ancestors 'none'",
};

type ImageRow = { contentType: string; published: boolean; stored: boolean; content: Buffer | null };

// Image ids are never reused for different bytes, so the id is a strong validator.
function matchesETag(request: Request, etag: string) {
  const header = request.headers.get("if-none-match");
  if (!header) return false;
  return header.split(",").some((tag) => {
    const value = tag.trim();
    return value === "*" || value.replace(/^W\//, "") === etag;
  });
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isArticleImageId(id)) return new Response(null, { status: 404, headers: privateHeaders });

  try {
    return await serveImage(request, id);
  } catch (error) {
    unstable_rethrow(error);
    // A database or disk outage is temporary, so it is not cached as a missing image.
    throttledLog("error", "Article image lookup failed.", { error });
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

/**
 * The image's bytes: from the database for an image uploaded before 0.7.0 that hasn't been moved
 * yet, otherwise from the image store. The move writes the file before it clears the database copy,
 * so the bytes are always in one place or the other.
 */
async function readBytes(id: string, image: ImageRow) {
  if (image.content) return image.content;
  if (!image.stored) {
    const [legacy] = await queryRows<{ content: Buffer | null }>("SELECT content FROM article_images WHERE id = $1", [id]);
    if (legacy?.content) return legacy.content;
  }
  const bytes = await articleImageStore().read(id);
  // A row without its file means the image volume is missing, out of date, or was restored apart
  // from the database.
  if (!bytes) throttledLog("error", "An article image's file is missing from the image store.", { id });
  return bytes;
}

async function serveImage(request: Request, id: string) {
  const etag = `"${id}"`;
  const notModified = matchesETag(request, etag);
  // Only published images skip the session lookup, and their bytes are skipped when the browser has them.
  const [image] = await queryRows<ImageRow>(articleImageLookupQuery, [id, notModified]);
  if (!image) return new Response(null, { status: 404, headers: privateHeaders });

  if (image.published) {
    const headers = { ...publicHeaders, ...contentHeaders, ETag: etag };
    if (notModified) return new Response(null, { status: 304, headers });
    const bytes = await readBytes(id, image);
    if (!bytes) return new Response(null, { status: 404, headers: privateHeaders });
    return new Response(new Uint8Array(bytes), {
      headers: { ...headers, "Content-Type": image.contentType },
    });
  }

  // Draft images are only for signed-in editors and are never cached.
  if (!(await getAdminSession())) return new Response(null, { status: 404, headers: privateHeaders });
  const bytes = await readBytes(id, image);
  if (!bytes) return new Response(null, { status: 404, headers: privateHeaders });

  return new Response(new Uint8Array(bytes), {
    headers: { ...privateHeaders, ...contentHeaders, "Content-Type": image.contentType },
  });
}
