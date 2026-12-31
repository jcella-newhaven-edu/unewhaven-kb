// Addresses of the admin area's article and topic editors. No imports, so client and server code,
// pages and server actions alike, can use it. Public guide and topic addresses are in
// lib/browse-links.ts.

/** An article's editor. */
export function adminArticleHref(slug: string) {
  return `/admin/articles/${encodeURIComponent(slug)}`;
}

/** A topic's edit page. */
export function adminTopicHref(slug: string) {
  return `/admin/topics/${encodeURIComponent(slug)}`;
}
