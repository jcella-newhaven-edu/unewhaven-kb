// Links and labels for the Topics and All guides pages. No imports, so client and server code can both use it
// without pulling in the data layer.

/** A guide as the browse pages list it: its title, linking to its page. */
export type GuideLink = { slug: string; title: string; href: string };

/** The Topics page, or one topic or subtopic on it when a slug is given. */
export function topicHref(topicSlug?: string) {
  return topicSlug ? `/topics/${encodeURIComponent(topicSlug)}` : "/topics";
}

/** One guide's page. */
export function guideHref(slug: string) {
  return `/articles/${encodeURIComponent(slug)}`;
}

/** "1 guide", "2 guides". */
export const guideCount = (n: number) => `${n} ${n === 1 ? "guide" : "guides"}`;
