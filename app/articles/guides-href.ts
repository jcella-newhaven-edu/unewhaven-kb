// Links for the All guides page. No imports, so client and server code can both use it without
// pulling in the data layer.

/** The All guides page, narrowed to one topic or subtopic when a slug is given. */
export function allGuidesHref(topicSlug?: string) {
  return topicSlug ? `/articles?topic=${encodeURIComponent(topicSlug)}` : "/articles";
}

/** One guide's page. */
export function guideHref(slug: string) {
  return `/articles/${encodeURIComponent(slug)}`;
}
