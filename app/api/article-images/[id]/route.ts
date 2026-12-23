import { unstable_rethrow } from "next/navigation";
import { getAdminSession } from "@/lib/admin/auth";
import { isArticleImageId } from "@/lib/article-media";
import { queryRows } from "@/lib/postgres";

const privateHeaders = { "Cache-Control": "private, no-store" };
// Caches must check each use, which costs a 304 at most, so unpublishing an image takes effect at once.
const publicHeaders = { "Cache-Control": "public, no-cache" };
const contentHeaders = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; sandbox; frame-ancestors 'none'",
};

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
    // A database outage is temporary, so it is not cached as a missing image.
    console.error("Article image lookup failed.", error);
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

async function serveImage(request: Request, id: string) {
  const etag = `"${id}"`;
  const notModified = matchesETag(request, etag);
  const imagePath = `/api/article-images/${id}`;
  const imageNode = `$.** ? (@.type == "image" && @.attrs.src == ${JSON.stringify(imagePath)})`;
  // Only published images skip the session lookup, and their bytes are skipped when the browser has them.
  const [image] = await queryRows<{ contentType: string; published: boolean; content: Buffer | null }>(
    `SELECT i.content_type AS "contentType", p.published,
            CASE WHEN p.published AND NOT $3 THEN i.content END AS content
       FROM article_images i
       CROSS JOIN LATERAL (
         SELECT EXISTS (SELECT 1 FROM articles a WHERE a.published AND a.body @? $2::jsonpath) AS published
       ) p
      WHERE i.id = $1`,
    [id, imageNode, notModified],
  );
  if (!image) return new Response(null, { status: 404, headers: privateHeaders });

  if (image.published) {
    const headers = { ...publicHeaders, ...contentHeaders, ETag: etag };
    if (notModified) return new Response(null, { status: 304, headers });
    if (!image.content) return new Response(null, { status: 404, headers: privateHeaders });
    return new Response(new Uint8Array(image.content), {
      headers: { ...headers, "Content-Type": image.contentType },
    });
  }

  // Draft images are only for signed-in editors and are never cached.
  if (!(await getAdminSession())) return new Response(null, { status: 404, headers: privateHeaders });
  const [draft] = await queryRows<{ content: Buffer }>("SELECT content FROM article_images WHERE id = $1", [id]);
  if (!draft) return new Response(null, { status: 404, headers: privateHeaders });

  return new Response(new Uint8Array(draft.content), {
    headers: { ...privateHeaders, ...contentHeaders, "Content-Type": image.contentType },
  });
}
