import { NextResponse, type NextRequest } from "next/server";
import { guideHref, topicHref } from "@/lib/browse-links";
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

/**
 * /articles?topic=<slug> was a topic's list on the All guides page in 0.4.0; it is now the topic's
 * own page, /topics/<slug>. The topic parameter is dropped and any other query kept. An empty
 * ?topic= is left on /articles, the All guides page. Redirects in next.config.ts can't do this:
 * they pass the whole query on, so the new address would keep ?topic=.
 */
function oldTopicListRedirect(request: NextRequest) {
  const topic = request.nextUrl.searchParams.get("topic");
  if (!topic) return NextResponse.next();
  // "." and ".." would be dot segments in the new path, so the redirect would land on /topics or
  // the home page, and browsers keep a 308. No topic has either slug, so it's a 404 instead.
  if (topic === "." || topic === "..") return NextResponse.rewrite(new URL(NOT_FOUND_PATH, request.url));
  const url = request.nextUrl.clone();
  url.pathname = topicHref(topic);
  url.searchParams.delete("topic");
  return NextResponse.redirect(url, 308);
}

// Article, topic and getting started pages stream with a 200 status once rendering starts, so check
// the slug here first: renamed articles get a permanent redirect and unknown slugs a real 404.
// If the lookup fails the request goes through and the page does the same checks.
export async function proxy(request: NextRequest) {
  if (request.method !== "GET" && request.method !== "HEAD") return NextResponse.next();
  if (request.nextUrl.pathname === "/articles") return oldTopicListRedirect(request);

  const [, section, encodedSlug] = request.nextUrl.pathname.split("/");
  let slug: string;
  try {
    slug = decodeURIComponent(encodedSlug);
  } catch {
    return NextResponse.next();
  }
  if (!slug) return NextResponse.next();
  // No article, topic or getting started page has NUL in its slug, and PostgreSQL refuses it in text.
  if (slug.includes("\0")) return NextResponse.rewrite(new URL(NOT_FOUND_PATH, request.url));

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

  if (current === null) return NextResponse.rewrite(new URL(NOT_FOUND_PATH, request.url));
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
    // Only old topic links, so the All guides page itself never waits for the proxy.
    { source: "/articles", has: [{ type: "query", key: "topic" }] },
    { source: "/articles/:slug", missing: [{ type: "header", key: "next-router-prefetch" }] },
    { source: "/articles/:slug", missing: [{ type: "header", key: "rsc" }] },
    { source: "/topics/:topic", missing: [{ type: "header", key: "next-router-prefetch" }] },
    { source: "/topics/:topic", missing: [{ type: "header", key: "rsc" }] },
    { source: "/getting-started/:slug", missing: [{ type: "header", key: "next-router-prefetch" }] },
    { source: "/getting-started/:slug", missing: [{ type: "header", key: "rsc" }] },
  ],
};
