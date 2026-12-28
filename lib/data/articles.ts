import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { notCached } from "@/lib/data/cache";
import { queryRows } from "@/lib/postgres";
import type { JSONContent } from "@tiptap/core";
import type { ArticleAudience } from "@/lib/article-audience";

export type Article = {
  slug: string;
  title: string;
  summary: string;
  topicSlug: string;
  topicSlugs: string[];
  body: JSONContent;
  bodyText: string;
  published: boolean;
  updated: Date;
  /** Who the article is written for: a label readers see, never access control. */
  audience: ArticleAudience;
};

// What lists need: everything except the body.
export type ArticleSummary = Omit<Article, "body" | "bodyText" | "published">;

/** An article as its page shows it: when it was first published is for search engines' structured data. */
export type PublishedArticle = Article & { publishedAt: Date | null };

const summaryFields = `a.slug, a.title, a.summary, a.topic_slug AS "topicSlug", a.updated, a.audience,
  ARRAY(SELECT m.topic_slug FROM article_topic_memberships m WHERE m.article_slug = a.slug
        ORDER BY (m.topic_slug = a.topic_slug) DESC, m.topic_slug) AS "topicSlugs"`;

/** One published article by its current slug or a historical URL. */
export async function getArticle(slug: string) {
  "use cache";
  // Only found articles are cached. The slug comes from the URL, so caching misses would let
  // requests for made-up slugs push real pages out of the cache.
  if (slug.includes("\0")) {
    cacheLife(notCached);
    return null;
  }

  const [article] = await queryRows<PublishedArticle>(
    `SELECT ${summaryFields}, a.body, a.body_text AS "bodyText", a.published, a.published_at AS "publishedAt"
     FROM articles a
     WHERE a.slug = COALESCE((SELECT article_slug FROM article_slug_redirects WHERE old_slug = $1), $1)
       AND a.published`,
    [slug],
  );
  if (!article) {
    cacheLife(notCached);
    return null;
  }
  cacheLife("days");
  cacheTag("articles", `article:${slug}`);
  return article;
}

/** Resolve current and historical slugs to published article links. */
export async function resolvePublishedArticleSlugs(slugs: string[]) {
  "use cache";
  cacheLife("days");
  cacheTag("articles");

  return queryRows<{ requestedSlug: string; slug: string }>(
    `SELECT requested.slug AS "requestedSlug", a.slug
     FROM unnest($1::text[]) AS requested(slug)
     LEFT JOIN article_slug_redirects r ON r.old_slug = requested.slug
     JOIN articles a ON a.slug = COALESCE(r.article_slug, requested.slug)
     WHERE a.published`,
    [slugs],
  );
}

/** Every published article, A to Z. */
export async function getAllArticles() {
  "use cache";
  cacheLife("days");
  cacheTag("articles");

  return queryRows<ArticleSummary>(
    `SELECT ${summaryFields} FROM articles a WHERE a.published ORDER BY a.title, a.slug`,
  );
}

/** The most recently updated published articles. */
export async function getRecentArticles(limit: number) {
  "use cache";
  cacheLife("days");
  cacheTag("articles");

  return queryRows<ArticleSummary>(
    `SELECT ${summaryFields} FROM articles a WHERE a.published ORDER BY a.updated DESC, a.slug LIMIT $1`,
    [limit],
  );
}

const WORDS_PER_MINUTE = 200;

export function readingMinutes(text: string) {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / WORDS_PER_MINUTE));
}

/** A guide listed under "Related guides" on an article page. */
export type RelatedGuide = Pick<Article, "slug" | "title" | "summary" | "audience">;

const relatedGuidesShown = 5;

/**
 * The guides an article lists after its body, up to five: the ones its editor picked, in their
 * order, leaving out any that aren't published (drafts and articles in the trash). When none of
 * the picks can be shown, other published guides nearby instead, most recently updated first:
 * those in the article's primary topic, then those anywhere in that topic's top-level topic, its
 * subtopics included. Tagged "articles", which every publish, unpublish, rename and move to the
 * trash refreshes, so a picked guide's title, URL and visibility stay current; and "topics", since
 * the nearby guides depend on where the topics sit.
 */
export async function getRelatedGuides(slug: string) {
  "use cache";
  cacheLife("days");
  cacheTag("articles", "topics", `article:${slug}`);

  return queryRows<RelatedGuide>(
    `WITH source AS (
       SELECT a.slug, a.topic_slug, COALESCE(t.parent_slug, a.topic_slug) AS root_slug
       FROM articles a LEFT JOIN topics t ON t.slug = a.topic_slug
       WHERE a.slug = $1 AND a.published
     ), picked AS (
       SELECT target.slug, target.title, target.summary, target.audience, g.position
       FROM source
       JOIN article_related_guides g ON g.article_slug = source.slug
       JOIN articles target ON target.slug = g.related_slug AND target.published
     ), nearby AS (
       SELECT c.slug, c.title, c.summary, c.audience, c.updated,
              min(CASE WHEN m.topic_slug = s.topic_slug THEN 1 ELSE 2 END) AS tier
       FROM source s
       JOIN topics scope ON scope.slug = s.root_slug OR scope.parent_slug = s.root_slug
       JOIN article_topic_memberships m ON m.topic_slug = scope.slug
       JOIN articles c ON c.slug = m.article_slug AND c.published AND c.slug <> s.slug
       WHERE NOT EXISTS (SELECT 1 FROM picked)
       GROUP BY c.slug, c.title, c.summary, c.audience, c.updated
     )
     SELECT slug, title, summary, audience FROM (
       SELECT slug, title, summary, audience, 0 AS tier, position AS n, NULL::timestamptz AS updated FROM picked
       UNION ALL
       SELECT slug, title, summary, audience, tier, 0, updated FROM nearby
     ) listed
     ORDER BY tier, n, updated DESC NULLS LAST, slug
     LIMIT $2`,
    [slug, relatedGuidesShown],
  );
}
