import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { getAllArticles } from "@/lib/data/articles";
import { getTopics } from "@/lib/data/topics";
import { guideHref, topicHref } from "@/lib/browse-links";
import { siteUrl } from "@/lib/site-links";

/**
 * /sitemap.xml: the home page, Topics, each topic and subtopic with published guides, All guides,
 * every published guide with the day it was last updated, and the accessibility statement.
 *
 * Rendered at request time, like the pages, so the build needs no database and the sitemap never
 * lists guides from an earlier build. connection() comes before any query: without it, Next.js
 * would run the cached queries while prerendering at build time. The queries are the pages' own
 * cached ones, so most requests don't reach PostgreSQL, and admin changes refresh them.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const [topics, articles] = await Promise.all([getTopics(), getAllArticles()]);

  // articleCount counts published guides, and a topic's includes its subtopics'.
  const topicSlugs = topics.flatMap((topic) => [topic, ...topic.subtopics])
    .filter((topic) => topic.articleCount > 0)
    .map((topic) => topic.slug);

  return [
    { url: siteUrl("/") },
    { url: siteUrl(topicHref()) },
    ...topicSlugs.map((slug) => ({ url: siteUrl(topicHref(slug)) })),
    { url: siteUrl("/articles") },
    ...articles.map((article) => ({ url: siteUrl(guideHref(article.slug)), lastModified: article.updated })),
    { url: siteUrl("/accessibility") },
  ];
}
