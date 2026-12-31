// The WHERE conditions that decide whether a public page exists, shared by the pages' cached
// lookups (lib/data/articles.ts, lib/data/getting-started.ts) and proxy.ts, which gives a missing
// page its 404 before the page streams. Kept apart from those modules, with no imports, so the
// proxy doesn't load next/cache. If one copy changed without the other, the proxy would give real
// pages a 404 or let missing ones through with a 200 status.

/** A published article by its current slug ($1) or an old one; the articles table is `a`. */
export const PUBLISHED_ARTICLE_BY_SLUG =
  "a.slug = COALESCE((SELECT article_slug FROM article_slug_redirects WHERE old_slug = $1), $1) AND a.published";

/**
 * A published getting started group with its page on this site, by slug ($1); a link to another
 * site has no page here. The getting_started_groups table is `g`.
 */
export const LOCAL_GETTING_STARTED_GROUP_BY_SLUG = "g.slug = $1 AND g.published AND g.external_url IS NULL";
