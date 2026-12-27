"use server";

import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import type { PoolClient } from "pg";
import { auditActor, recordAudit } from "@/lib/admin/audit";
import { readAdminSession } from "@/lib/admin/auth";
import { canPublish } from "@/lib/admin/roles";
import { isArticleSlug } from "@/lib/admin/validation";
import { log } from "@/lib/log";
import { withTransaction } from "@/lib/postgres";
import { topicUsedByTrash } from "@/lib/trash";
import { defaultTopicIcon, isTopicIcon } from "@/lib/topic-icons";

export type TopicActionState = {
  error?: string;
  fieldErrors?: Record<string, string>;
  /** The session expired or is missing: the editor can sign in again in another tab and retry. */
  signInRequired?: boolean;
};

type TopicFields = {
  slug: string;
  title: string;
  icon: string | null;
  description: string;
  sortOrder: number;
  parentSlug: string | null;
};

type TopicVersion = {
  updatedToken: string;
  title: string;
  description: string;
  sortOrder: number;
  icon: string;
  parentSlug: string | null;
  hasChildren: boolean;
  /** Articles not in the trash, or their working drafts, use the topic. */
  hasArticles: boolean;
  /** Articles in the trash that use the topic, through the article or its working draft. */
  trashedCount: number;
};

const signIn = { error: "Sign in with an editorial account to change topics.", signInRequired: true };
const staleTopic = { error: "This topic changed or was removed. Reload the page before trying again." };
const missingParent = { fieldErrors: { parentSlug: "Choose an existing top-level topic." } };
const sessionUnavailable = { error: "Your sign-in could not be checked. Try again." };
const topicsForbidden = { error: "Only editors and administrators can change topics." };

function field(form: FormData, name: string, optional = false) {
  const values = form.getAll(name);
  if (optional && values.length === 0) return "";
  return values.length === 1 && typeof values[0] === "string" && values[0].isWellFormed()
    && !values[0].includes("\0") ? values[0] : null;
}

function topicFields(form: FormData, creating: boolean): { data: TopicFields } | { fieldErrors: Record<string, string> } {
  const rawSlug = field(form, "slug") ?? "";
  const slug = creating ? rawSlug.trim() : rawSlug;
  const title = field(form, "title")?.trim() ?? "";
  const icon = field(form, "icon");
  const description = field(form, "description", true)?.trim();
  const parent = field(form, "parentSlug", true);
  const order = field(form, "sortOrder")?.trim() ?? "";
  const sortOrder = Number(order);
  const fieldErrors: Record<string, string> = {};

  if (creating && (slug.length > 96 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))) {
    fieldErrors.slug = "Use up to 96 lowercase letters, numbers, or hyphen-separated words.";
  } else if (creating && slug === "new") {
    fieldErrors.slug = "Choose a URL slug other than new.";
  }
  if (!title || title.length > 160 || /[\r\n\t]/.test(title)) {
    fieldErrors.title = "Enter a single-line title between 1 and 160 characters.";
  }
  if (form.has("icon") && (icon === null || !isTopicIcon(icon))) {
    fieldErrors.icon = "Choose an icon from the catalog.";
  }
  if (description === undefined || description.length > 500) {
    fieldErrors.description = "Use 500 characters or fewer for the description.";
  }
  if (parent === null || (parent !== "" && (!isArticleSlug(parent) || parent === slug))) {
    fieldErrors.parentSlug = parent === slug ? "A topic cannot be its own parent." : "Choose an existing top-level topic.";
  }
  if (!/^-?\d{1,10}$/.test(order) || sortOrder < -2147483648 || sortOrder > 2147483647) {
    fieldErrors.sortOrder = "Enter a whole number between -2,147,483,648 and 2,147,483,647.";
  }

  if (Object.keys(fieldErrors).length > 0) return { fieldErrors };
  return { data: { slug, title, icon, description: description ?? "", sortOrder, parentSlug: parent || null } };
}

function topicVersion(form: FormData) {
  const slug = field(form, "slug") ?? "";
  const updatedToken = field(form, "updatedToken") ?? "";
  if (!isArticleSlug(slug) || !/^\d{1,10}$/.test(updatedToken)) return null;
  return { slug, updatedToken };
}

async function withLockedTopics<Result>(run: (client: PoolClient) => Promise<Result>): Promise<Result> {
  return withTransaction(async (client) => {
    // Article saves take a conflicting row-share lock while selecting their topic.
    // Once this lock is held, separate statements see committed article references.
    await client.query("LOCK TABLE topics IN EXCLUSIVE MODE");
    return run(client);
  });
}

async function canUseParent(client: PoolClient, parentSlug: string | null) {
  if (parentSlug === null) return true;
  const { rowCount } = await client.query(
    "SELECT 1 FROM topics WHERE slug = $1 AND parent_slug IS NULL",
    [parentSlug],
  );
  return rowCount === 1;
}

async function currentTopic(client: PoolClient, slug: string) {
  const { rows } = await client.query<TopicVersion>(
    `WITH uses AS (
       SELECT a.slug AS article_slug, a.deleted_at IS NOT NULL AS trashed FROM articles a
       WHERE EXISTS (SELECT 1 FROM article_topic_memberships m WHERE m.article_slug = a.slug AND m.topic_slug = $1)
          OR EXISTS (
            SELECT 1 FROM article_working_drafts d
            WHERE d.article_slug = a.slug AND (d.topic_slug = $1 OR $1 = ANY(d.topic_slugs))
          )
     )
     SELECT t.xmin::text AS "updatedToken", t.title, t.description, t.sort_order AS "sortOrder", t.icon,
            t.parent_slug AS "parentSlug",
            EXISTS (SELECT 1 FROM topics c WHERE c.parent_slug = t.slug) AS "hasChildren",
            EXISTS (SELECT 1 FROM uses WHERE NOT trashed) AS "hasArticles",
            (SELECT count(DISTINCT article_slug) FROM uses WHERE trashed)::integer AS "trashedCount"
     FROM topics t WHERE t.slug = $1`,
    [slug],
  );
  return rows[0];
}

type TopicValues = Pick<TopicVersion, "title" | "description" | "sortOrder" | "parentSlug" | "icon">;

/** Changed topic fields as audit details. The description is named but not copied. */
function topicChanges(before: TopicValues, after: TopicValues) {
  const changed: string[] = [];
  const details: Record<string, unknown> = {};
  for (const key of ["title", "description", "sortOrder", "parentSlug", "icon"] as const) {
    if (before[key] === after[key]) continue;
    changed.push(key);
    if (key !== "description") details[key] = { from: before[key], to: after[key] };
  }
  return { changed, ...details };
}

function refreshTopics(...slugs: (string | null)[]) {
  updateTag("topics");
  updateTag("articles");
  for (const slug of new Set(slugs)) {
    if (!slug) continue;
    const tag = `topic:${slug}`;
    if (tag.length <= 256) updateTag(tag);
  }

  revalidatePath("/");
  revalidatePath("/topics");
  revalidatePath("/topics/[topic]", "page");
  // Article pages name their topics. The All guides page (/articles) doesn't, so it's left alone.
  revalidatePath("/articles/[slug]", "page");
  revalidatePath("/search");
  revalidatePath("/api/search");
  revalidatePath("/_not-found");
  revalidatePath("/admin/topics");
}

export async function createTopic(_previous: TopicActionState, form: FormData): Promise<TopicActionState> {
  const session = await readAdminSession();
  if (session === undefined) return sessionUnavailable;
  if (!session) return signIn;
  if (!canPublish(session.role)) return topicsForbidden;

  const parsed = topicFields(form, true);
  if ("fieldErrors" in parsed) return parsed;
  const { slug, title, icon, description, sortOrder, parentSlug } = parsed.data;

  try {
    const failure = await withLockedTopics(async (client) => {
      if (!await canUseParent(client, parentSlug)) return missingParent;
      const { rowCount } = await client.query(
        `INSERT INTO topics (slug, title, description, sort_order, parent_slug, icon)
         VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (slug) DO NOTHING`,
        [slug, title, description, sortOrder, parentSlug, icon ?? defaultTopicIcon],
      );
      if (rowCount !== 1) return { fieldErrors: { slug: "A topic already uses this slug." } };
      await recordAudit(client, auditActor(session), {
        action: "topic.created",
        entityId: slug,
        entityLabel: title,
        details: { parentSlug, sortOrder, icon: icon ?? defaultTopicIcon },
      });
    });
    if (failure) return failure;
  } catch (error) {
    log("error", "Topic insert failed.", { error });
    return { error: "The topic could not be saved. Try again." };
  }

  refreshTopics(slug, parentSlug);
  redirect(`/admin/topics/${encodeURIComponent(slug)}?saved=1`);
}

export async function updateTopic(_previous: TopicActionState, form: FormData): Promise<TopicActionState> {
  const session = await readAdminSession();
  if (session === undefined) return sessionUnavailable;
  if (!session) return signIn;
  if (!canPublish(session.role)) return topicsForbidden;

  const version = topicVersion(form);
  if (!version) return staleTopic;
  const parsed = topicFields(form, false);
  if ("fieldErrors" in parsed) return parsed;
  const { slug, updatedToken } = version;
  const { title, icon, description, sortOrder, parentSlug } = parsed.data;

  let priorParent: string | null;
  try {
    const outcome = await withLockedTopics(async (client) => {
      const current = await currentTopic(client, slug);
      if (current?.updatedToken !== updatedToken) return staleTopic;
      if (parentSlug && current.hasChildren) {
        return { fieldErrors: { parentSlug: "Move this topic’s children before assigning it a parent." } };
      }
      if (!await canUseParent(client, parentSlug)) return missingParent;

      await client.query(
        `UPDATE topics SET title = $2, description = $3, sort_order = $4, parent_slug = $5,
                           icon = COALESCE($6, icon) WHERE slug = $1`,
        [slug, title, description, sortOrder, parentSlug, icon],
      );
      await recordAudit(client, auditActor(session), {
        action: "topic.updated",
        entityId: slug,
        entityLabel: title,
        details: topicChanges(current, { title, description, sortOrder, parentSlug, icon: icon ?? current.icon }),
      });
      return { priorParent: current.parentSlug };
    });
    if (!("priorParent" in outcome)) return outcome;
    priorParent = outcome.priorParent;
  } catch (error) {
    log("error", "Topic update failed.", { error });
    return { error: "The topic could not be saved. Try again." };
  }

  refreshTopics(slug, parentSlug, priorParent);
  redirect(`/admin/topics/${encodeURIComponent(slug)}?saved=1`);
}

export async function deleteTopic(_previous: TopicActionState, form: FormData): Promise<TopicActionState> {
  const session = await readAdminSession();
  if (session === undefined) return sessionUnavailable;
  if (session === null) return signIn;
  if (session.role !== "admin") return { error: "Only administrators can delete topics." };

  const version = topicVersion(form);
  if (!version) return staleTopic;
  const { slug, updatedToken } = version;

  let parent: string | null;
  try {
    const outcome = await withLockedTopics(async (client) => {
      const current = await currentTopic(client, slug);
      if (current?.updatedToken !== updatedToken) return staleTopic;
      if (current.hasArticles) return { error: "Move this topic’s articles before deleting the topic." };
      if (current.trashedCount) return { error: topicUsedByTrash(current.trashedCount) };
      if (current.hasChildren) return { error: "Move or delete this topic’s subtopics before deleting the topic." };

      await client.query("DELETE FROM topics WHERE slug = $1", [slug]);
      // Everything the topic had, so it can be recreated by hand.
      await recordAudit(client, auditActor(session), {
        action: "topic.deleted",
        entityId: slug,
        entityLabel: current.title,
        details: {
          slug,
          title: current.title,
          description: current.description,
          sortOrder: current.sortOrder,
          parentSlug: current.parentSlug,
          icon: current.icon,
        },
      });
      return { parent: current.parentSlug };
    });
    if (!("parent" in outcome)) return outcome;
    parent = outcome.parent;
  } catch (error) {
    log("error", "Topic deletion failed.", { error });
    return { error: "The topic could not be deleted. Try again." };
  }

  refreshTopics(slug, parent);
  redirect("/admin/topics?deleted=1");
}
