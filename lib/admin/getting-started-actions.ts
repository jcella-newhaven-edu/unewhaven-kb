"use server";

import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import type { PoolClient } from "pg";
import { auditActor, recordAudit } from "@/lib/admin/audit";
import { readAdminSession, type AdminSession } from "@/lib/admin/auth";
import { canPublish } from "@/lib/admin/roles";
import { GETTING_STARTED_TAG } from "@/lib/data/getting-started";
import {
  GETTING_STARTED_GROUPS_MAX,
  isGettingStartedGroupId,
  parseGettingStartedForm,
  type GettingStartedFieldErrors,
  type GettingStartedFields,
} from "@/lib/getting-started";
import { log } from "@/lib/log";
import { withTransaction } from "@/lib/postgres";

export type GettingStartedActionState = {
  error?: string;
  fieldErrors?: GettingStartedFieldErrors;
  /** The session expired or is missing: the editor can sign in again in another tab and retry. */
  signInRequired?: boolean;
};

export type MoveGettingStartedResult = {
  error?: string;
  signInRequired?: boolean;
  /** Where the group is now, counted from 1, and how many groups there are. */
  position?: number;
  count?: number;
};

const signIn = { error: "Sign in with an editor or administrator account to change getting started groups.", signInRequired: true };
const sessionUnavailable = { error: "Your sign-in could not be checked. Try again." };
const publishersOnly = { error: "Only editors and administrators can change getting started groups." };
const staleGroup = { error: "This group changed or was removed. Reload the page before trying again." };
const missingGuide = {
  fieldErrors: { guideSlugs: "A chosen guide was deleted, or renamed before it was published. Remove it, or reload the page." },
};

/** The session of an editor or administrator (only an administrator when `adminOnly`), or the state to return instead. */
async function publisher(adminOnly = false): Promise<{ session: AdminSession } | { failure: GettingStartedActionState }> {
  const session = await readAdminSession();
  if (session === undefined) return { failure: sessionUnavailable };
  if (session === null) return { failure: signIn };
  if (adminOnly && session.role !== "admin") return { failure: { error: "Only administrators can delete getting started groups." } };
  if (!canPublish(session.role)) return { failure: publishersOnly };
  return { session };
}

function formValue(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

// The public pages and sitemap read the groups through caches under this tag. Guides' own changes
// refresh them through the "articles" tag (lib/admin/article-actions.ts).
function refreshGettingStarted() {
  updateTag(GETTING_STARTED_TAG);
  revalidatePath("/getting-started");
  revalidatePath("/getting-started/[slug]", "page");
  revalidatePath("/admin/getting-started");
}

type Guide = { slug: string; title: string };

/**
 * The chosen guides as they are now, in order, or null when one no longer exists. A guide renamed
 * since the form loaded is followed through its old URL to its new slug; two picks that now name
 * the same guide keep the first. Each guide is locked against deletion until the save commits.
 */
async function currentGuides(client: PoolClient, slugs: string[]): Promise<Guide[] | null> {
  if (!slugs.length) return [];
  const { rows } = await client.query<Guide>(
    `SELECT a.slug, a.title
     FROM unnest($1::text[]) WITH ORDINALITY AS picked(slug, n)
     LEFT JOIN article_slug_redirects r ON r.old_slug = picked.slug
     JOIN articles a ON a.slug = COALESCE(r.article_slug, picked.slug)
     ORDER BY picked.n
     FOR KEY SHARE OF a`,
    [slugs],
  );
  if (rows.length < slugs.length) return null;
  const seen = new Set<string>();
  return rows.filter(({ slug }) => !seen.has(slug) && seen.add(slug));
}

async function saveGuides(client: PoolClient, groupId: string, guides: Guide[]) {
  await client.query("DELETE FROM getting_started_items WHERE group_id = $1", [groupId]);
  if (!guides.length) return;
  await client.query(
    `INSERT INTO getting_started_items (group_id, article_slug, position)
     SELECT $1, picked.slug, picked.n FROM unnest($2::text[]) WITH ORDINALITY AS picked(slug, n)`,
    [groupId, guides.map(({ slug }) => slug)],
  );
}

function kindOf(externalUrl: string | null) {
  return externalUrl ? "link" : "page";
}

export async function createGettingStartedGroup(
  _previous: GettingStartedActionState,
  form: FormData,
): Promise<GettingStartedActionState> {
  const access = await publisher();
  if ("failure" in access) return access.failure;
  const parsed = parseGettingStartedForm(form, true);
  if ("fieldErrors" in parsed) return parsed;
  const fields = parsed.data;

  try {
    const failure = await withTransaction(async (client): Promise<GettingStartedActionState | undefined> => {
      // Taken by every change to the list's order, so each new group gets the next position.
      await client.query("LOCK TABLE getting_started_groups IN SHARE ROW EXCLUSIVE MODE");
      const { rows: [{ count }] } = await client.query<{ count: number }>(
        "SELECT count(*)::integer AS count FROM getting_started_groups",
      );
      if (count >= GETTING_STARTED_GROUPS_MAX) {
        return { error: `There are already ${GETTING_STARTED_GROUPS_MAX} groups. Delete one before adding another.` };
      }
      const guides = await currentGuides(client, fields.guideSlugs);
      if (!guides) return missingGuide;
      const { rows: [group] } = await client.query<{ id: string }>(
        `INSERT INTO getting_started_groups (slug, title, intro, external_url, published, position, created_by, updated_by)
         SELECT $1, $2, $3, $4, $5, COALESCE(max(position), 0) + 1, $6, $6 FROM getting_started_groups
         ON CONFLICT (slug) DO NOTHING RETURNING id::text`,
        [fields.slug, fields.title, fields.intro, fields.externalUrl, fields.published, access.session.id],
      );
      if (!group) return { fieldErrors: { slug: "Another group already uses this URL slug." } };
      await saveGuides(client, group.id, guides);
      await recordAudit(client, auditActor(access.session), {
        action: "getting_started.created",
        entityId: group.id,
        entityLabel: fields.title,
        details: {
          slug: fields.slug,
          kind: kindOf(fields.externalUrl),
          published: fields.published,
          ...(fields.externalUrl ? { externalUrl: fields.externalUrl } : { guides: guides.map(({ title }) => title) }),
        },
      });
    });
    if (failure) return failure;
  } catch (error) {
    log("error", "Getting started group insert failed.", { error });
    return { error: "The group could not be saved. Try again." };
  }

  refreshGettingStarted();
  redirect("/admin/getting-started?saved=created");
}

type GroupBefore = { slug: string; title: string; intro: string; externalUrl: string | null; published: boolean };

/** Changed fields as audit details. The intro is named but not copied, like a topic's description. */
function groupChanges(before: GroupBefore & { guides: Guide[] }, after: GettingStartedFields & { guides: Guide[] }) {
  const changed: string[] = [];
  const details: Record<string, unknown> = {};
  const change = (key: string, from: unknown, to: unknown, copy = true) => {
    changed.push(key);
    if (copy) details[key] = { from, to };
  };
  if (before.title !== after.title) change("title", before.title, after.title);
  if (before.intro !== after.intro) change("intro", null, null, false);
  if (kindOf(before.externalUrl) !== after.kind) change("kind", kindOf(before.externalUrl), after.kind);
  if (before.externalUrl !== after.externalUrl && before.externalUrl && after.externalUrl) {
    change("externalUrl", before.externalUrl, after.externalUrl);
  }
  if (before.guides.map(({ slug }) => slug).join("\0") !== after.guides.map(({ slug }) => slug).join("\0")) {
    change("guides", before.guides.map(({ title }) => title), after.guides.map(({ title }) => title));
  }
  if (before.published !== after.published) change("published", before.published, after.published);
  return { changed, ...details };
}

export async function updateGettingStartedGroup(
  _previous: GettingStartedActionState,
  form: FormData,
): Promise<GettingStartedActionState> {
  const access = await publisher();
  if ("failure" in access) return access.failure;
  const id = formValue(form, "id");
  const updatedToken = formValue(form, "updatedToken");
  if (!isGettingStartedGroupId(id) || !/^\d{1,10}$/.test(updatedToken)) return staleGroup;
  const parsed = parseGettingStartedForm(form, false);
  if ("fieldErrors" in parsed) return parsed;
  const fields = parsed.data;

  try {
    const failure = await withTransaction(async (client): Promise<GettingStartedActionState | undefined> => {
      // The table before the row, as an import takes it: locking the row first lets an import
      // that changes the group take the table in between, and the two deadlock.
      await client.query("LOCK TABLE getting_started_groups IN SHARE ROW EXCLUSIVE MODE");
      const { rows: [before] } = await client.query<GroupBefore>(
        `SELECT slug, title, intro, external_url AS "externalUrl", published FROM getting_started_groups
         WHERE id = $1 AND xmin::text = $2 FOR UPDATE`,
        [id, updatedToken],
      );
      if (!before) return staleGroup;
      const { rows: beforeGuides } = await client.query<Guide>(
        `SELECT a.slug, a.title FROM getting_started_items i JOIN articles a ON a.slug = i.article_slug
         WHERE i.group_id = $1 ORDER BY i.position`,
        [id],
      );
      const guides = await currentGuides(client, fields.guideSlugs);
      if (!guides) return missingGuide;
      await client.query(
        `UPDATE getting_started_groups
         SET title = $2, intro = $3, external_url = $4, published = $5, updated_by = $6, updated_at = statement_timestamp()
         WHERE id = $1`,
        [id, fields.title, fields.intro, fields.externalUrl, fields.published, access.session.id],
      );
      await saveGuides(client, id, guides);
      await recordAudit(client, auditActor(access.session), {
        action: "getting_started.updated",
        entityId: id,
        entityLabel: fields.title,
        details: groupChanges({ ...before, guides: beforeGuides }, { ...fields, guides }),
      });
    });
    if (failure) return failure;
  } catch (error) {
    log("error", "Getting started group update failed.", { error });
    return { error: "The group could not be saved. Try again." };
  }

  refreshGettingStarted();
  redirect("/admin/getting-started?saved=updated");
}

export async function deleteGettingStartedGroup(
  _previous: GettingStartedActionState,
  form: FormData,
): Promise<GettingStartedActionState> {
  const access = await publisher(true);
  if ("failure" in access) return access.failure;
  const id = formValue(form, "id");
  if (!isGettingStartedGroupId(id)) return staleGroup;

  try {
    const deleted = await withTransaction(async (client) => {
      await client.query("LOCK TABLE getting_started_groups IN SHARE ROW EXCLUSIVE MODE");
      // The guides go with the group, so read them first.
      const { rows: guides } = await client.query<Guide>(
        `SELECT a.slug, a.title FROM getting_started_items i JOIN articles a ON a.slug = i.article_slug
         WHERE i.group_id = $1 ORDER BY i.position`,
        [id],
      );
      const { rows: [before] } = await client.query<GroupBefore>(
        `DELETE FROM getting_started_groups WHERE id = $1
         RETURNING slug, title, intro, external_url AS "externalUrl", published`,
        [id],
      );
      if (!before) return false;
      // Everything it had, so it can be made again by hand.
      await recordAudit(client, auditActor(access.session), {
        action: "getting_started.deleted",
        entityId: id,
        entityLabel: before.title,
        details: {
          slug: before.slug,
          title: before.title,
          intro: before.intro,
          kind: kindOf(before.externalUrl),
          published: before.published,
          ...(before.externalUrl ? { externalUrl: before.externalUrl } : { guides: guides.map(({ slug }) => slug) }),
        },
      });
      return true;
    });
    if (!deleted) return { error: "This group was already deleted. Reload the page." };
  } catch (error) {
    log("error", "Deleting a getting started group failed.", { error });
    return { error: "The group could not be deleted. Try again." };
  }

  refreshGettingStarted();
  redirect("/admin/getting-started?saved=deleted");
}

/**
 * Moves a group one place up or down the list. Called directly rather than from a form, so the
 * list can keep focus on the button that was pressed. Moving the first group up or the last down
 * changes nothing.
 */
export async function moveGettingStartedGroup(id: unknown, direction: unknown): Promise<MoveGettingStartedResult> {
  const access = await publisher();
  if ("failure" in access) return access.failure;
  if (!isGettingStartedGroupId(id) || (direction !== "up" && direction !== "down")) return staleGroup;

  let result: MoveGettingStartedResult;
  try {
    result = await withTransaction(async (client) => {
      await client.query("LOCK TABLE getting_started_groups IN SHARE ROW EXCLUSIVE MODE");
      const { rows } = await client.query<{ id: string; title: string }>(
        "SELECT id::text, title FROM getting_started_groups ORDER BY position, id",
      );
      const from = rows.findIndex((row) => row.id === id);
      if (from < 0) return staleGroup;
      const to = direction === "up" ? from - 1 : from + 1;
      if (to < 0 || to >= rows.length) return { position: from + 1, count: rows.length };

      const order = rows.map((row) => row.id);
      [order[from], order[to]] = [order[to], order[from]];
      // Numbered 1, 2, 3… again, which closes any gaps deletions left. Only rows whose position
      // changes are written, so a move doesn't make other groups' open edit forms stale.
      await client.query(
        `UPDATE getting_started_groups g SET position = o.n
         FROM unnest($1::bigint[]) WITH ORDINALITY AS o(id, n)
         WHERE g.id = o.id AND g.position <> o.n`,
        [order],
      );
      await recordAudit(client, auditActor(access.session), {
        action: "getting_started.moved",
        entityId: id,
        entityLabel: rows[from].title,
        details: { position: { from: from + 1, to: to + 1 } },
      });
      return { position: to + 1, count: rows.length };
    });
  } catch (error) {
    log("error", "Moving a getting started group failed.", { error });
    return { error: "The group could not be moved. Try again." };
  }

  if (result.error) return result;
  refreshGettingStarted();
  return result;
}
