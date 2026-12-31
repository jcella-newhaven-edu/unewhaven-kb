import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { notCached } from "@/lib/data/cache";
import { LOCAL_GETTING_STARTED_GROUP_BY_SLUG } from "@/lib/data/published-lookups";
import type { ArticleAudience } from "@/lib/article-audience";
import { queryRows } from "@/lib/postgres";

/** The cache tag the admin Getting started actions update. */
export const GETTING_STARTED_TAG = "getting-started";

/** A card on the Getting started page. */
export type GettingStartedCard = {
  slug: string;
  title: string;
  intro: string;
  /** Set for a link to another site; null for a page on this site. */
  externalUrl: string | null;
  /** A page's published guides; 0 for a link. */
  guideCount: number;
};

/** A group's page: its title, intro and published guides in order. */
export type GettingStartedPage = {
  slug: string;
  title: string;
  intro: string;
  guides: { slug: string; title: string; summary: string; audience: ArticleAudience }[];
};

/**
 * The published groups, in the order administrators set, for the Getting started page and the
 * sitemap. A page whose guides are all unpublished or in the trash is left out, so the page never
 * offers an empty list; it comes back when one of its guides is published again. Tagged "articles"
 * as well, which every publish, unpublish, rename and move to the trash refreshes.
 */
export async function getGettingStartedGroups(): Promise<GettingStartedCard[]> {
  "use cache";
  cacheLife("days");
  cacheTag(GETTING_STARTED_TAG, "articles");

  return queryRows<GettingStartedCard>(
    `SELECT slug, title, intro, "externalUrl", "guideCount" FROM (
       SELECT g.slug, g.title, g.intro, g.external_url AS "externalUrl", g.position, g.id,
              (SELECT count(*)::integer FROM getting_started_items i
               JOIN articles a ON a.slug = i.article_slug AND a.published
               WHERE i.group_id = g.id) AS "guideCount"
       FROM getting_started_groups g WHERE g.published
     ) shown
     WHERE "externalUrl" IS NOT NULL OR "guideCount" > 0
     ORDER BY position, id`,
  );
}

/**
 * A published page on this site by its slug, with its published guides in order, or null when
 * there's none: an unknown slug, an unpublished group, or a link to another site. A page whose
 * guides are all unpublished is still found, with none, so a saved link to it still works.
 */
export async function getGettingStartedPage(slug: string): Promise<GettingStartedPage | null> {
  "use cache";
  // Only found pages are cached, so made-up slugs from URLs can't push real pages out of the cache.
  if (slug.includes("\0")) {
    cacheLife(notCached);
    return null;
  }

  const [page] = await queryRows<GettingStartedPage>(
    `SELECT g.slug, g.title, g.intro,
            COALESCE((
              SELECT jsonb_agg(jsonb_build_object('slug', a.slug, 'title', a.title, 'summary', a.summary, 'audience', a.audience) ORDER BY i.position)
              FROM getting_started_items i JOIN articles a ON a.slug = i.article_slug AND a.published
              WHERE i.group_id = g.id
            ), '[]'::jsonb) AS guides
     FROM getting_started_groups g
     WHERE ${LOCAL_GETTING_STARTED_GROUP_BY_SLUG}`,
    [slug],
  );
  if (!page) {
    cacheLife(notCached);
    return null;
  }
  cacheLife("days");
  cacheTag(GETTING_STARTED_TAG, "articles");
  return page;
}
