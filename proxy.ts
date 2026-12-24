import { NextResponse, type NextRequest } from "next/server";
import { LOOKUP_TIMEOUT_MS, queryLookupRows } from "@/lib/postgres";

// Matches no route, so a rewrite here renders app/not-found.tsx with a real 404 status.
const NOT_FOUND_PATH = "/_kb-not-found";
const FOUND_TTL_MS = 30_000;
const MAX_FOUND = 1000;

// Best effort: current slugs found recently skip the lookup, and if one is unpublished or renamed
// meanwhile, the page's own checks still apply. Missing and old slugs are never kept, so a newly
// published article is never a 404 and a redirect is never stale.
const found = new Map<string, number>();

async function currentSlug(section: string, slug: string): Promise<string | null> {
  if (section === "articles") {
    // One lookup: the current slug, through article_slug_redirects for an old one.
    const [article] = await queryLookupRows<{ slug: string }>(
      `SELECT a.slug FROM articles a
       WHERE a.slug = COALESCE((SELECT article_slug FROM article_slug_redirects WHERE old_slug = $1), $1)
         AND a.published`,
      [slug],
    );
    return article?.slug ?? null;
  }
  const [topic] = await queryLookupRows<{ found: number }>("SELECT 1 AS found FROM topics WHERE slug = $1", [slug]);
  return topic ? slug : null;
}

// The page does the same checks, so a slow lookup gives up early rather than delay the page.
// The lookup pool stops the abandoned query too (see lib/postgres.ts).
function withTimeout<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${LOOKUP_TIMEOUT_MS} ms`)), LOOKUP_TIMEOUT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// Article and topic pages stream with a 200 status once rendering starts, so check the slug
// here first: renamed articles get a permanent redirect and unknown slugs a real 404.
// If the lookup fails the request goes through and the page does the same checks.
export async function proxy(request: NextRequest) {
  if (request.method !== "GET" && request.method !== "HEAD") return NextResponse.next();

  const [, section, encodedSlug] = request.nextUrl.pathname.split("/");
  let slug: string;
  try {
    slug = decodeURIComponent(encodedSlug);
  } catch {
    return NextResponse.next();
  }
  if (!slug || slug.includes("\0")) return NextResponse.next();

  const key = `${section}/${slug}`;
  const expires = found.get(key);
  if (expires !== undefined && expires > Date.now()) return NextResponse.next();
  found.delete(key);

  let current: string | null;
  try {
    current = await withTimeout(currentSlug(section, slug));
  } catch (error) {
    console.error("Slug lookup in proxy failed:", error instanceof Error ? error.message : error);
    return NextResponse.next();
  }

  if (current === null) return NextResponse.rewrite(new URL(NOT_FOUND_PATH, request.url));
  if (current !== slug) {
    const url = request.nextUrl.clone();
    url.pathname = `/articles/${encodeURIComponent(current)}`;
    return NextResponse.redirect(url, 308);
  }
  if (found.size >= MAX_FOUND) found.clear();
  found.set(key, Date.now() + FOUND_TTL_MS);
  return NextResponse.next();
}

export const config = {
  // Router prefetches skip the lookup; the navigation that follows still runs it. A prefetch
  // always has the RSC header too, so a page request that only adds the prefetch header is checked.
  matcher: [
    { source: "/articles/:slug", missing: [{ type: "header", key: "next-router-prefetch" }] },
    { source: "/articles/:slug", missing: [{ type: "header", key: "rsc" }] },
    { source: "/topics/:topic", missing: [{ type: "header", key: "next-router-prefetch" }] },
    { source: "/topics/:topic", missing: [{ type: "header", key: "rsc" }] },
  ],
};
