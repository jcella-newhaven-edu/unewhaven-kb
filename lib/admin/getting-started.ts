import "server-only";
import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/admin/auth";
import { canPublish } from "@/lib/admin/roles";
import { isGettingStartedGroupId } from "@/lib/getting-started";
import { queryRows } from "@/lib/postgres";

/** A group as the admin pages show it. */
export type ManagedGettingStartedGroup = {
  id: string;
  slug: string;
  title: string;
  intro: string;
  externalUrl: string | null;
  published: boolean;
  position: number;
  updatedToken: string;
  updatedAt: Date;
  /** A page's chosen guides, in order, whatever their state. */
  guideSlugs: string[];
  /** How many of them readers see: published ones. */
  publishedGuideCount: number;
};

const fields = `g.id::text, g.slug, g.title, g.intro, g.external_url AS "externalUrl", g.published, g.position,
  g.xmin::text AS "updatedToken", g.updated_at AS "updatedAt",
  ARRAY(SELECT i.article_slug FROM getting_started_items i WHERE i.group_id = g.id ORDER BY i.position) AS "guideSlugs",
  (SELECT count(*)::integer FROM getting_started_items i JOIN articles a ON a.slug = i.article_slug AND a.published
   WHERE i.group_id = g.id) AS "publishedGuideCount"`;

// Editors and administrators manage the groups, as they do topics. Student workers don't.
async function requirePublisher() {
  const session = await getAdminSession();
  if (!session || !canPublish(session.role)) redirect("/admin");
  return session;
}

/** Every group, in the order the Getting started page lists them. */
export async function listManagedGettingStartedGroups(): Promise<ManagedGettingStartedGroup[]> {
  await requirePublisher();
  return queryRows<ManagedGettingStartedGroup>(`SELECT ${fields} FROM getting_started_groups g ORDER BY g.position, g.id`);
}

export async function getManagedGettingStartedGroup(id: string): Promise<ManagedGettingStartedGroup | null> {
  await requirePublisher();
  if (!isGettingStartedGroupId(id)) return null;
  const [group] = await queryRows<ManagedGettingStartedGroup>(`SELECT ${fields} FROM getting_started_groups g WHERE g.id = $1`, [id]);
  return group ?? null;
}
