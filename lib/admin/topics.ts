import "server-only";
import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/admin/auth";
import { canPublish } from "@/lib/admin/roles";
import { queryRows } from "@/lib/postgres";

export type ManagedTopic = {
  slug: string;
  title: string;
  icon: string;
  description: string;
  sortOrder: number;
  parentSlug: string | null;
  parentTitle: string | null;
  /** Articles listed under the topic, drafts and working drafts included, but not those in the trash. */
  articleCount: number;
  /** Articles in the trash listed under the topic. They block its deletion until restored or purged. */
  trashedCount: number;
  childCount: number;
  updatedToken: string;
};

export async function listManagedTopics(): Promise<ManagedTopic[]> {
  const session = await getAdminSession();
  // Student workers choose topics in the editor but don't manage them.
  if (!session || !canPublish(session.role)) redirect("/admin");

  return queryRows<ManagedTopic>(`
    SELECT t.slug, t.title, t.icon, t.description, t.sort_order AS "sortOrder",
           t.parent_slug AS "parentSlug", p.title AS "parentTitle",
           COALESCE(a.article_count, 0) AS "articleCount", COALESCE(a.trashed_count, 0) AS "trashedCount",
           COALESCE(c.child_count, 0) AS "childCount",
           t.xmin::text AS "updatedToken"
    FROM topics t
    LEFT JOIN topics p ON t.parent_slug = p.slug
    LEFT JOIN (
      SELECT assignments.topic_slug,
             (count(*) FILTER (WHERE article.deleted_at IS NULL))::integer AS article_count,
             (count(*) FILTER (WHERE article.deleted_at IS NOT NULL))::integer AS trashed_count
      FROM (
        SELECT article_slug, topic_slug FROM article_topic_memberships
        UNION
        SELECT d.article_slug, assigned.topic_slug FROM article_working_drafts d
        CROSS JOIN LATERAL unnest(ARRAY[d.topic_slug] || d.topic_slugs) AS assigned(topic_slug)
      ) assignments
      JOIN articles article ON article.slug = assignments.article_slug
      GROUP BY assignments.topic_slug
    ) a ON a.topic_slug = t.slug
    LEFT JOIN (SELECT parent_slug, count(*)::integer AS child_count FROM topics GROUP BY parent_slug) c
      ON c.parent_slug = t.slug
    ORDER BY t.sort_order, t.title, t.slug
  `);
}
