import { NextResponse, type NextRequest } from "next/server";
import { guideHref } from "@/lib/browse-links";
import { LOCAL_GETTING_STARTED_GROUP_BY_SLUG, PUBLISHED_ARTICLE_BY_SLUG } from "@/lib/data/published-lookups";
import { LOOKUP_TIMEOUT_MS, queryLookupRows, withTimeout } from "@/lib/postgres";
import { throttledLog } from "@/lib/throttled-log";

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
      `SELECT a.slug FROM articles a WHERE ${PUBLISHED_ARTICLE_BY_SLUG}`,
      [slug],
    );
    return article?.slug ?? null;
  }
  if (section === "getting-started") {
    // Only published pages on this site have a page here; a link to another site has none.
    const [group] = await queryLookupRows<{ found: number }>(
      `SELECT 1 AS found FROM getting_started_groups g WHERE ${LOCAL_GETTING_STARTED_GROUP_BY_SLUG}`,
      [slug],
    );
    return group ? slug : null;
  }
  const [topic] = await queryLookupRows<{ found: number }>("SELECT 1 AS found FROM topics WHERE slug = $1", [slug]);
  return topic ? slug : null;
}

// Article, topic and getting started pages stream with a 200 status once rendering starts, so check
// the slug here first: renamed articles get a permanent redirect and unknown slugs a real 404.
// If the lookup fails the request goes through and the page does the same checks.
export async function proxy(request: NextRequest) {
  if (request.method !== "GET" && request.method !== "HEAD") return NextResponse.next();
  const notFound = () => NextResponse.rewrite(new URL(NOT_FOUND_PATH, request.url));

  // A section page such as /articles has no slug, so it goes through unchecked. An admin page's
  // slug or id, as in /admin/articles/<slug>, is only checked for what no page can have.
  const segments = request.nextUrl.pathname.split("/");
  const admin = segments[1] === "admin";
  const [section, encodedSlug = ""] = segments.slice(admin ? 2 : 1);
  let slug: string;
  try {
    slug = decodeURIComponent(encodedSlug);
  } catch {
    // Malformed percent-encoding, such as a link cut off inside a character: Next.js couldn't
    // decode it for the page either, and would answer with a bare 500.
    return notFound();
  }
  // No page has NUL in its slug or id, and PostgreSQL refuses it in text.
  if (slug.includes("\0")) return notFound();
  if (!slug || admin) return NextResponse.next();

  const key = `${section}/${slug}`;
  const expires = found.get(key);
  if (expires !== undefined && expires > Date.now()) return NextResponse.next();
  found.delete(key);

  let current: string | null;
  try {
    // The page does the same checks, so a slow lookup gives up early rather than delay the page.
    // The lookup pool stops the abandoned query too (see lib/postgres.ts).
    current = await withTimeout(currentSlug(section, slug), LOOKUP_TIMEOUT_MS);
  } catch (error) {
    throttledLog("error", "Slug lookup in proxy failed.", { error });
    return NextResponse.next();
  }

  if (current === null) return notFound();
  if (current !== slug) {
    const url = request.nextUrl.clone();
    url.pathname = guideHref(current);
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
    { source: "/getting-started/:slug", missing: [{ type: "header", key: "next-router-prefetch" }] },
    { source: "/getting-started/:slug", missing: [{ type: "header", key: "rsc" }] },
    // Admin pages with a slug or id in the address, prefetches too: they are only checked for
    // malformed encoding and NUL, which needs no lookup.
    "/admin/:section/:id",
  ],
};
