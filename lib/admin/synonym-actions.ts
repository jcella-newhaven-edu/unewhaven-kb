"use server";

import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { auditActor, recordAudit } from "@/lib/admin/audit";
import { readAdminSession, type AdminSession } from "@/lib/admin/auth";
import { isSynonymGroupId, SEARCH_SYNONYMS_TAG } from "@/lib/data/search-synonyms";
import { log } from "@/lib/log";
import { withTransaction } from "@/lib/postgres";
import { parseSynonymTerms, SYNONYM_GROUPS_MAX } from "@/lib/search-synonyms";

export type SynonymActionState = {
  error?: string;
  fieldErrors?: { terms?: string };
  /** The session expired or is missing: the admin can sign in again in another tab and retry. */
  signInRequired?: boolean;
};

const signIn = { error: "Sign in with an administrator account to manage search synonyms.", signInRequired: true };
const sessionUnavailable = { error: "Your sign-in could not be checked. Try again." };
const adminOnly = { error: "Only administrators can manage search synonyms." };
const staleGroup = { error: "This synonym group changed or was removed. Reload the page before trying again." };

/** The administrator's session, or the state to return instead. */
async function administrator(): Promise<{ session: AdminSession } | { failure: SynonymActionState }> {
  const session = await readAdminSession();
  if (session === undefined) return { failure: sessionUnavailable };
  if (session === null) return { failure: signIn };
  if (session.role !== "admin") return { failure: adminOnly };
  return { session };
}

function formValue(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

function parseTerms(form: FormData): { terms: string[] } | { failure: SynonymActionState } {
  const parsed = parseSynonymTerms(formValue(form, "terms"));
  return "error" in parsed ? { failure: { fieldErrors: { terms: parsed.error } } } : parsed;
}

// What the Activity page names a group by: its terms.
function groupLabel(terms: string[]) {
  return terms.join(", ");
}

// Search reads the groups through a cache under this tag; updating it applies the change to the
// next search.
function refreshSearch() {
  updateTag(SEARCH_SYNONYMS_TAG);
}

export async function createSynonymGroup(_previous: SynonymActionState, form: FormData): Promise<SynonymActionState> {
  const access = await administrator();
  if ("failure" in access) return access.failure;
  const parsed = parseTerms(form);
  if ("failure" in parsed) return parsed.failure;
  const { terms } = parsed;

  try {
    const created = await withTransaction(async (client) => {
      // Concurrent saves can pass the cap by a few groups, which is harmless.
      const { rows: [{ count }] } = await client.query<{ count: number }>(
        "SELECT count(*)::integer AS count FROM search_synonym_groups",
      );
      if (count >= SYNONYM_GROUPS_MAX) return false;
      const { rows: [group] } = await client.query<{ id: string }>(
        `INSERT INTO search_synonym_groups (terms, created_by, updated_by) VALUES ($1, $2, $2) RETURNING id::text`,
        [terms, access.session.id],
      );
      await recordAudit(client, auditActor(access.session), {
        action: "synonym.created",
        entityId: group.id,
        entityLabel: groupLabel(terms),
        details: { terms },
      });
      return true;
    });
    if (!created) {
      return { error: `There are already ${SYNONYM_GROUPS_MAX} synonym groups. Delete or merge some before adding another.` };
    }
  } catch (error) {
    log("error", "Search synonym group insert failed.", { error });
    return { error: "The synonym group could not be saved. Try again." };
  }

  refreshSearch();
  redirect("/admin/search-synonyms?saved=created");
}

export async function updateSynonymGroup(_previous: SynonymActionState, form: FormData): Promise<SynonymActionState> {
  const access = await administrator();
  if ("failure" in access) return access.failure;
  const id = formValue(form, "id");
  const updatedToken = formValue(form, "updatedToken");
  if (!isSynonymGroupId(id) || !/^\d{1,10}$/.test(updatedToken)) return staleGroup;
  const parsed = parseTerms(form);
  if ("failure" in parsed) return parsed.failure;
  const { terms } = parsed;

  try {
    const saved = await withTransaction(async (client) => {
      // The table before the row, as an import takes it: locking the row first lets an import
      // that changes the group take the table in between, and the two deadlock.
      await client.query("LOCK TABLE search_synonym_groups IN SHARE ROW EXCLUSIVE MODE");
      const { rows: [before] } = await client.query<{ terms: string[] }>(
        "SELECT terms FROM search_synonym_groups WHERE id = $1 AND xmin::text = $2 FOR UPDATE",
        [id, updatedToken],
      );
      if (!before) return false;
      await client.query(
        `UPDATE search_synonym_groups SET terms = $2, updated_by = $3, updated_at = statement_timestamp() WHERE id = $1`,
        [id, terms, access.session.id],
      );
      const changed = before.terms.join("\0") !== terms.join("\0");
      await recordAudit(client, auditActor(access.session), {
        action: "synonym.updated",
        entityId: id,
        entityLabel: groupLabel(terms),
        details: changed ? { changed: ["terms"], terms: { from: before.terms, to: terms } } : { changed: [] },
      });
      return true;
    });
    if (!saved) return staleGroup;
  } catch (error) {
    log("error", "Search synonym group update failed.", { error });
    return { error: "The synonym group could not be saved. Try again." };
  }

  refreshSearch();
  redirect("/admin/search-synonyms?saved=updated");
}

export async function deleteSynonymGroup(_previous: SynonymActionState, form: FormData): Promise<SynonymActionState> {
  const access = await administrator();
  if ("failure" in access) return access.failure;
  const id = formValue(form, "id");
  if (!isSynonymGroupId(id)) return staleGroup;

  try {
    const deleted = await withTransaction(async (client) => {
      const { rows: [before] } = await client.query<{ terms: string[] }>(
        "DELETE FROM search_synonym_groups WHERE id = $1 RETURNING terms",
        [id],
      );
      if (!before) return false;
      // The terms, so the group can be added again by hand.
      await recordAudit(client, auditActor(access.session), {
        action: "synonym.deleted",
        entityId: id,
        entityLabel: groupLabel(before.terms),
        details: { terms: before.terms },
      });
      return true;
    });
    if (!deleted) return { error: "This synonym group was already deleted. Reload the page." };
  } catch (error) {
    log("error", "Deleting a search synonym group failed.", { error });
    return { error: "The synonym group could not be deleted. Try again." };
  }

  refreshSearch();
  redirect("/admin/search-synonyms?saved=deleted");
}
