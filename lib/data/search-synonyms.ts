import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { requireAdminPage } from "@/lib/admin/access";
import { isPositiveBigintId } from "@/lib/form-fields";
import { queryRows } from "@/lib/postgres";

/** The cache tag the admin synonym actions update. */
export const SEARCH_SYNONYMS_TAG = "search-synonyms";

/**
 * Every synonym group's terms, for search. Cached, since search reads them for most searches with
 * few results; admin changes update the tag at once, and the lifetime covers changes made outside
 * the app. The list is small: at most SYNONYM_GROUPS_MAX groups of SYNONYM_TERMS_MAX terms.
 */
export async function getSearchSynonymGroups(): Promise<string[][]> {
  "use cache";
  cacheLife("hours");
  cacheTag(SEARCH_SYNONYMS_TAG);

  const rows = await queryRows<{ terms: string[] }>("SELECT terms FROM search_synonym_groups ORDER BY id");
  return rows.map(({ terms }) => terms);
}

export type ManagedSynonymGroup = {
  id: string;
  terms: string[];
  updatedToken: string;
  updatedAt: Date;
  updatedByName: string | null;
};

const managedFields = `g.id::text, g.terms, g.xmin::text AS "updatedToken", g.updated_at AS "updatedAt",
  updater.display_name AS "updatedByName"`;
const managedFrom = "search_synonym_groups g LEFT JOIN admin_accounts updater ON updater.id = g.updated_by";

/** A group's ID as the URL and forms carry it: a positive whole number. */
export const isSynonymGroupId = isPositiveBigintId;

/** Every group, in the order their first terms sort. For the admin page. */
export async function listSynonymGroups(): Promise<ManagedSynonymGroup[]> {
  // Only administrators manage synonyms, as they do search insights.
  await requireAdminPage("admin");
  return queryRows<ManagedSynonymGroup>(`SELECT ${managedFields} FROM ${managedFrom} ORDER BY g.terms[1], g.id`);
}

export async function getSynonymGroup(id: string): Promise<ManagedSynonymGroup | null> {
  await requireAdminPage("admin");
  if (!isSynonymGroupId(id)) return null;
  const [group] = await queryRows<ManagedSynonymGroup>(`SELECT ${managedFields} FROM ${managedFrom} WHERE g.id = $1`, [id]);
  return group ?? null;
}
