"use server";

import { isDeepStrictEqual } from "node:util";
import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import type { JSONContent } from "@tiptap/core";
import { DatabaseError, type PoolClient } from "pg";
import {
  articleAliases,
  closeRevisionMerge,
  readLockedArticle,
  readRevisionSnapshot,
  readWorkingDraft,
  recordBaseline,
  recordRevision,
  sameSnapshot,
  saveWorkingDraft,
  type ArticleSnapshot,
  type LockedArticle,
  type WorkingDraft,
} from "@/lib/admin/article-editorial";
import {
  articleChanges,
  articleTopicList,
  auditActor,
  auditPersonName,
  recordAudit,
  topicsDiffer,
  type AuditActor,
} from "@/lib/admin/audit";
import { readAdminSession, type AdminSession } from "@/lib/admin/auth";
import { duplicateSlugCandidates, duplicateSource, duplicateTitle } from "@/lib/admin/article-duplicate";
import { canPublish } from "@/lib/admin/roles";
import { defaultArticleAudience } from "@/lib/article-audience";
import { lockArticleImages, missingImageError } from "@/lib/admin/image-cleanup";
import { templateTextFailure } from "@/lib/admin/template-text";
import {
  type ArticleActionState,
  type ArticleInput,
  validateArticle,
  validateArticleEditVersion,
  validateArticleRevisionId,
} from "@/lib/admin/validation";
import { log } from "@/lib/log";
import { withTransaction } from "@/lib/postgres";
import { articleInTrash, slugInTrash } from "@/lib/trash";
import { purgeExpiredTrash } from "@/lib/admin/trash";

export type { ArticleActionState } from "@/lib/admin/validation";

type Change = { slug: string; notice: string; publicTopics?: string[]; aliases?: string[] } | { failure: ArticleActionState };

const staleArticle = "This article changed or was removed. Reload the page before trying again.";
const staleReview = {
  error: "Someone else changed the review owner or due date while you were editing. Your edits are still here.",
  fieldErrors: { reviewToken: "Undo your review changes to save your other edits, then set them again after the page reloads." },
};
const slugConflict = { fieldErrors: { slug: "An article or its URL redirect already uses this slug." } };
const slugTrashConflict = { fieldErrors: { slug: slugInTrash } };
const inTrash = { error: articleInTrash };
const signIn = { error: "Sign in with an editorial account to change articles.", signInRequired: true };
const saveFailed = { error: "The article could not be saved. Try again." };
const sessionUnavailable = { error: "Your sign-in could not be checked. Try again." };
const missingImage = { fieldErrors: { body: missingImageError } };
const relatedGuideGone = "A related guide was deleted or renamed after this page was opened. Remove it and save, then reload the page to see the current guides.";
const publishForbidden = {
  error: "Student workers can’t publish. Use Submit for review to ask an editor or administrator to publish your changes.",
};
const reviewScheduleForbidden = { error: "Only editors and administrators can change the review owner or due date." };
const submitForbidden = { error: "Editors and administrators publish changes themselves. Use Review and publish instead." };
const nothingToReview = { error: "Save a change to the article before submitting it for review." };
const studentDiscardForbidden =
  "Student workers can discard only working drafts that they started and nobody else has saved. Ask an editor or administrator to discard this one.";

/**
 * Why a save is refused for the session's role, or null if it isn't: student workers can't publish
 * or change the review schedule, and only they submit changes for review.
 */
function roleFailure(
  session: AdminSession,
  { published, intent, ownerId, reviewDueOn }: Pick<ArticleInput, "published" | "intent" | "ownerId" | "reviewDueOn">,
) {
  if (canPublish(session.role)) return intent === "submit-review" ? submitForbidden : null;
  if (published || intent === "apply") return publishForbidden;
  if (ownerId !== undefined || reviewDueOn !== undefined) return reviewScheduleForbidden;
  return null;
}

/**
 * Refuses publishing, or submitting for review, while the body still has a new-article template's
 * placeholder text, such as "Step one.", saying what is left and where. Saving a draft or working
 * draft is always allowed, so an author can finish the article later. The message is the save's
 * error, shown in the Publication card and the review dialog the author published from, and the
 * body's, which marks the editor invalid.
 */
function templateTextRefusal(body: JSONContent | null, { publishes, submits }: { publishes: boolean; submits: boolean }) {
  if (!publishes && !submits) return null;
  const message = templateTextFailure(body, publishes ? "publish" : "submit");
  return message ? { error: message, fieldErrors: { body: message } } : null;
}

/**
 * Asks an editor or administrator to publish the article's draft or working draft, or asks again
 * after it was returned, which clears the note. Call with the article row locked. The new request
 * token always moves forward, so a stale Withdraw or Return form can't act on it.
 */
async function requestReview(client: PoolClient, session: AdminSession, slug: string, title: string, workingDraft: boolean) {
  const { rows: [previous] } = await client.query<{ returned: boolean }>(
    "SELECT returned_at IS NOT NULL AS returned FROM article_review_requests WHERE article_slug = $1 FOR UPDATE",
    [slug],
  );
  await client.query(
    `INSERT INTO article_review_requests AS request (article_slug, submitted_by, submitted_at)
     VALUES ($1, $2, statement_timestamp())
     ON CONFLICT (article_slug) DO UPDATE SET
       submitted_by = excluded.submitted_by,
       submitted_at = GREATEST(excluded.submitted_at, COALESCE(request.returned_at, request.submitted_at) + interval '1 microsecond'),
       returned_by = NULL, returned_at = NULL, return_note = NULL`,
    [slug, session.id],
  );
  await recordAudit(client, auditActor(session), {
    action: "article.review_requested",
    entityId: slug,
    entityLabel: title,
    details: { workingDraft, resubmitted: previous?.returned ?? false },
  });
}

/**
 * Removes the article's review request, when it is published or its working draft discarded.
 * Returns who submitted it, as the audit log names people, if it was still awaiting review.
 */
async function clearReviewRequest(client: PoolClient, slug: string): Promise<string | null> {
  const { rows: [request] } = await client.query<{ pending: boolean; submitter: string | null }>(
    `DELETE FROM article_review_requests r WHERE r.article_slug = $1
     RETURNING r.returned_at IS NULL AS pending,
               (SELECT display_name FROM admin_accounts WHERE id = r.submitted_by) AS submitter`,
    [slug],
  );
  return request?.pending ? auditPersonName(request.submitter) : null;
}

type ArticleLock<Draft> = { prior: LockedArticle; draft: Draft } | { failure: ArticleActionState };

/**
 * Locks an article for a change and checks the form's tokens: the slug namespace lock, which bulk
 * imports also take before the article table, then the article row. Refuses an article in the
 * trash with `trashed`, and a gone article, an out-of-date `updatedToken`, or a working draft that
 * isn't the one `draftToken` names (or exists when it is null) as stale. Call after any topic
 * locks, the order every article change takes its locks in. A `draftToken` that is set only
 * matches an existing working draft, so then the draft is never null.
 */
async function lockArticleForChange(
  client: PoolClient, slug: string, updatedToken: string, draftToken: string, options?: { trashed?: ArticleActionState },
): Promise<ArticleLock<WorkingDraft>>;
async function lockArticleForChange(
  client: PoolClient, slug: string, updatedToken: string, draftToken: string | null, options?: { trashed?: ArticleActionState },
): Promise<ArticleLock<WorkingDraft | null>>;
async function lockArticleForChange(
  client: PoolClient,
  slug: string,
  updatedToken: string,
  draftToken: string | null,
  { trashed = inTrash }: { trashed?: ArticleActionState } = {},
): Promise<ArticleLock<WorkingDraft | null>> {
  await client.query("SELECT lock_article_slug_namespace()");
  const prior = await readLockedArticle(client, slug, updatedToken);
  if (prior === "trashed") return { failure: trashed };
  if (!prior) return { failure: { error: staleArticle } };
  const draft = await readWorkingDraft(client, slug);
  if ((draft?.updatedToken ?? null) !== draftToken) return { failure: { error: staleArticle } };
  return { prior, draft };
}

/** The form's article and version tokens, or the error to show when they are missing or malformed. */
function editVersion(form: FormData, slugField?: "slug" | "originalSlug") {
  const version = validateArticleEditVersion(form, slugField);
  return "fieldErrors" in version ? { error: Object.values(version.fieldErrors)[0] } : version.data;
}

async function lockSelectedTopics(client: PoolClient, topicSlugs: string[]): Promise<ArticleActionState | null> {
  // Topic deletion takes a conflicting lock before checking for article references.
  const { rows } = await client.query<{ slug: string }>(
    "SELECT slug FROM topics WHERE slug = ANY($1::text[]) ORDER BY slug FOR KEY SHARE",
    [topicSlugs],
  );
  if (rows.length === topicSlugs.length) return null;
  return rows.some(({ slug }) => slug === topicSlugs[0])
    ? { fieldErrors: { additionalTopicSlug: "Choose existing additional topics." } }
    : { fieldErrors: { topicSlug: "Choose an existing primary topic." } };
}

/**
 * Finds the article each related guide names, following an old URL to the article that has it
 * now, and keeps those articles from being renamed or deleted until commit. Call after the article
 * locks: every article change takes the slug namespace lock first, so two saves can't wait on each
 * other's picks, and no redirect can change meanwhile.
 *
 * Renaming a picked guide doesn't touch the articles that pick it, so an editor who had one open
 * still sends the old slug, and the form isn't stale. Following the redirect saves the guide they
 * picked instead of refusing every save. A guide renamed before it was ever published leaves no
 * redirect, so that and a deleted guide are refused, and the editor is told to reload.
 *
 * Returns the guides' current slugs in order, without repeats or any of `selfSlugs` (the article's
 * own slugs), which an old URL could otherwise bring back. An article in the trash is accepted, so a
 * save keeps a pick of one, which readers don't see, until someone removes it.
 */
async function lockRelatedGuides(
  client: PoolClient,
  relatedSlugs: string[],
  selfSlugs: string[] = [],
): Promise<{ relatedSlugs: string[] } | { failure: ArticleActionState }> {
  if (!relatedSlugs.length) return { relatedSlugs };
  const { rows } = await client.query<{ picked: string; slug: string }>(
    `SELECT picked.slug AS picked, a.slug FROM unnest($1::text[]) AS picked(slug)
     LEFT JOIN article_slug_redirects redirect ON redirect.old_slug = picked.slug
     JOIN articles a ON a.slug = COALESCE(redirect.article_slug, picked.slug)
     ORDER BY a.slug FOR KEY SHARE OF a`,
    [relatedSlugs],
  );
  const current = new Map(rows.map(({ picked, slug }) => [picked, slug]));
  if (relatedSlugs.some((slug) => !current.has(slug))) {
    return { failure: { fieldErrors: { relatedSlugs: relatedGuideGone } } };
  }
  const resolved = relatedSlugs.map((slug) => current.get(slug) as string);
  return { relatedSlugs: [...new Set(resolved)].filter((slug) => !selfSlugs.includes(slug)) };
}

/** Replaces the live article's related guides with `relatedSlugs`, in that order. */
async function saveRelatedGuides(client: PoolClient, slug: string, relatedSlugs: string[]) {
  await client.query("DELETE FROM article_related_guides WHERE article_slug = $1", [slug]);
  if (!relatedSlugs.length) return;
  await client.query(
    `INSERT INTO article_related_guides (article_slug, related_slug, position)
     SELECT $1, picked.slug, picked.position FROM unnest($2::text[]) WITH ORDINALITY AS picked(slug, position)`,
    [slug, relatedSlugs],
  );
}

/**
 * Whether another article, or a redirect to one, uses `slug`: "free", "taken", or "trash" when the
 * article using it is in the trash, so the editor can be told to restore or purge it first.
 */
async function slugUse(client: PoolClient, slug: string, currentSlug: string | null): Promise<"free" | "taken" | "trash"> {
  const { rows: [owner] } = await client.query<{ trashed: boolean }>(
    `SELECT a.deleted_at IS NOT NULL AS trashed FROM articles a
     WHERE a.slug IS DISTINCT FROM $2 AND (
       a.slug = $1 OR a.slug = (SELECT article_slug FROM article_slug_redirects WHERE old_slug = $1)
     )
     ORDER BY trashed LIMIT 1`,
    [slug, currentSlug],
  );
  return !owner ? "free" : owner.trashed ? "trash" : "taken";
}

function slugFailure(use: "taken" | "trash") {
  return use === "trash" ? slugTrashConflict : slugConflict;
}

// Call after the article locks. This locks the body's images until commit, so cleanup can't remove them.
async function hasMissingImage(client: PoolClient, body: JSONContent | null) {
  return body !== null && (await lockArticleImages(client, body)).length > 0;
}

function isSlugConflict(error: unknown) {
  return error instanceof DatabaseError && error.code === "23505"
    && (error.constraint === "articles_pkey" || error.constraint === "article_slug_redirects_pkey");
}

/**
 * Checks a new review owner: an editor or administrator in the editor's organization, since only
 * they can mark an article reviewed. The article's current owner is accepted whatever their role
 * now is, so a save that leaves the owner alone isn't refused.
 */
async function validateOwner(client: PoolClient, ownerId: string | null | undefined, editorId: string, slug: string | null) {
  if (!ownerId) return null;
  const { rowCount } = await client.query(
    `SELECT 1 FROM admin_accounts owner JOIN admin_accounts editor ON editor.tenant_id = owner.tenant_id
     WHERE owner.id = $1 AND editor.id = $2
       AND (owner.role IN ('admin', 'editor') OR owner.id = (SELECT owner_id FROM articles WHERE slug = $3))
     FOR KEY SHARE OF owner`,
    [ownerId, editorId, slug],
  );
  return rowCount === 1 ? null : { fieldErrors: { ownerId: "Choose an editorial account in your organization." } };
}

async function accountName(client: PoolClient, id: string | null | undefined) {
  if (!id) return null;
  const { rows: [account] } = await client.query<{ name: string }>(
    "SELECT display_name AS name FROM admin_accounts WHERE id = $1", [id],
  );
  return account?.name ? auditPersonName(account.name) : null;
}

/**
 * The review owner and due date changes a save will make, as audit details, or null if it changes
 * neither. Call before saving, with the article row locked.
 */
async function reviewChanges(
  client: PoolClient,
  slug: string,
  ownerId: string | null | undefined,
  reviewDueOn: string | null | undefined,
) {
  if (ownerId === undefined && reviewDueOn === undefined) return null;
  const { rows: [current] } = await client.query<{ ownerId: string | null; ownerName: string | null; reviewDueOn: string | null }>(
    `SELECT a.owner_id::text AS "ownerId", owner.display_name AS "ownerName",
            to_char(a.review_due_on, 'YYYY-MM-DD') AS "reviewDueOn"
     FROM articles a LEFT JOIN admin_accounts owner ON owner.id = a.owner_id WHERE a.slug = $1`,
    [slug],
  );
  if (!current) return null;
  const changed: string[] = [];
  const details: Record<string, unknown> = {};
  if (ownerId !== undefined && ownerId !== current.ownerId) {
    changed.push("owner");
    details.owner = { from: current.ownerName ? auditPersonName(current.ownerName) : null, to: await accountName(client, ownerId) };
  }
  if (reviewDueOn !== undefined && reviewDueOn !== current.reviewDueOn) {
    changed.push("reviewDueOn");
    details.reviewDueOn = { from: current.reviewDueOn, to: reviewDueOn };
  }
  return changed.length ? { changed, ...details } : null;
}

/**
 * Records the separate events for a change to an article's canonical row: a new URL slug, then
 * changed topics. Call before the save's own event, so the slug change comes first.
 */
async function recordCanonicalChanges(
  client: PoolClient,
  actor: AuditActor,
  before: ArticleSnapshot,
  after: ArticleSnapshot,
) {
  if (before.slug !== after.slug) {
    await recordAudit(client, actor, {
      action: "article.slug_changed",
      entityId: after.slug,
      entityLabel: after.title,
      details: { slug: { from: before.slug, to: after.slug } },
    });
  }
  if (topicsDiffer(before, after)) {
    await recordAudit(client, actor, {
      action: "article.topics_changed",
      entityId: after.slug,
      entityLabel: after.title,
      details: { topics: { from: articleTopicList(before), to: articleTopicList(after) } },
    });
  }
}

async function applySnapshot(
  client: PoolClient,
  previousSlug: string,
  snapshot: ArticleSnapshot,
  published: boolean,
  editorId: string,
  ownerId?: string | null,
  reviewDueOn?: string | null,
) {
  const { slug, title, summary, topicSlug, topicSlugs, body, bodyText, keywords, audience } = snapshot;
  await client.query(
    `UPDATE articles
     SET slug = $2, title = $3, summary = $4, topic_slug = $5, published = $6,
         body = $7::jsonb, body_text = $8, keywords = $14, audience = $15,
         updated = GREATEST(statement_timestamp(), updated + interval '1 microsecond'),
         last_editor_id = $9,
         published_at = CASE WHEN $6 THEN COALESCE(published_at, statement_timestamp()) ELSE published_at END,
         owner_id = CASE WHEN $10 THEN $11::uuid ELSE owner_id END,
         review_due_on = CASE WHEN $12 THEN $13::date ELSE review_due_on END
     WHERE slug = $1`,
    [previousSlug, slug, title, summary, topicSlug, published, JSON.stringify(body), bodyText, editorId,
      ownerId !== undefined, ownerId ?? null, reviewDueOn !== undefined, reviewDueOn ?? null, keywords, audience],
  );
  await saveTopicMemberships(client, slug, topicSlugs);
  await saveRelatedGuides(client, slug, snapshot.relatedSlugs);
}

async function saveReviewSettings(
  client: PoolClient,
  slug: string,
  ownerId: string | null | undefined,
  reviewDueOn: string | null | undefined,
) {
  await client.query(
    `UPDATE articles
     SET owner_id = CASE WHEN $2 THEN $3::uuid ELSE owner_id END,
         review_due_on = CASE WHEN $4 THEN $5::date ELSE review_due_on END
     WHERE slug = $1`,
    [slug, ownerId !== undefined, ownerId ?? null, reviewDueOn !== undefined, reviewDueOn ?? null],
  );
}

async function saveTopicMemberships(client: PoolClient, slug: string, selected: string[]) {
  await client.query(
    "DELETE FROM article_topics WHERE article_slug = $1 AND NOT (topic_slug = ANY($2::text[]))",
    [slug, selected],
  );
  await client.query(
    `INSERT INTO article_topics (article_slug, topic_slug)
     SELECT $1, topic_slug FROM unnest($2::text[]) AS chosen(topic_slug)
     ON CONFLICT (article_slug, topic_slug) DO NOTHING`,
    [slug, selected],
  );
}

async function affectedTopicRoutes(client: PoolClient, slugs: string[]) {
  const { rows } = await client.query<{ parentSlug: string }>(
    `SELECT DISTINCT parent_slug AS "parentSlug" FROM topics
     WHERE slug = ANY($1::text[]) AND parent_slug IS NOT NULL`,
    [slugs],
  );
  return [...slugs, ...rows.map(({ parentSlug }) => parentSlug)];
}

function refreshArticle(slug: string, affectedTopics: string[], aliases: string[]) {
  updateTag("articles");
  updateTag("topics");
  for (const articleSlug of new Set([slug, ...aliases])) {
    updateTag(`article:${articleSlug}`);
    const path = `/articles/${encodeURIComponent(articleSlug)}`;
    if (path.length <= 1024) revalidatePath(path);
    else revalidatePath("/articles/[slug]", "page");
  }
  for (const topic of new Set(affectedTopics)) {
    const tag = `topic:${topic}`;
    if (tag.length <= 256) updateTag(tag);
  }

  revalidatePath("/");
  // The All guides page (A to Z).
  revalidatePath("/articles");
  // Every topic's page lists the topics with their guide counts, so all of them change, not only affectedTopics'.
  revalidatePath("/topics");
  revalidatePath("/topics/[topic]", "page");
  // Getting started pages list guides by title and summary and leave out unpublished ones.
  revalidatePath("/getting-started");
  revalidatePath("/getting-started/[slug]", "page");
  revalidatePath("/search");
  revalidatePath("/api/search");
  revalidatePath("/_not-found");
}

function finishChange(change: Change) {
  if ("failure" in change) return change.failure;
  if (change.publicTopics) refreshArticle(change.slug, change.publicTopics, change.aliases ?? []);
  revalidatePath("/admin");
  revalidatePath("/admin/topics");
  revalidatePath("/admin/users");
  const editPath = `/admin/articles/${encodeURIComponent(change.slug)}`;
  revalidatePath(editPath);
  redirect(`${editPath}?saved=${change.notice}`);
}

export async function createArticle(_previous: ArticleActionState, form: FormData): Promise<ArticleActionState> {
  const session = await readAdminSession();
  if (session === undefined) return sessionUnavailable;
  if (!session) return signIn;

  const parsed = validateArticle(form);
  if ("fieldErrors" in parsed) return parsed;

  const { slug, title, summary, topicSlug, topicSlugs, published, content, intent, ownerId, reviewDueOn } = parsed.data;
  const forbidden = roleFailure(session, parsed.data);
  if (forbidden) return forbidden;
  if (!content) return saveFailed;
  const templateText = templateTextRefusal(content.body, { publishes: published, submits: intent === "submit-review" });
  if (templateText) return templateText;
  const keywords = parsed.data.keywords ?? [];
  const audience = parsed.data.audience ?? defaultArticleAudience;
  const submittedRelatedSlugs = parsed.data.relatedSlugs ?? [];
  let change: Change;
  try {
    change = await withTransaction(async (client) => {
      const failure = await lockSelectedTopics(client, topicSlugs);
      if (failure) return { failure };
      await client.query("SELECT lock_article_slug_namespace()");
      const use = await slugUse(client, slug, null);
      if (use !== "free") return { failure: slugFailure(use) };
      const ownershipFailure = await validateOwner(client, ownerId, session.id, null);
      if (ownershipFailure) return { failure: ownershipFailure };
      const related = await lockRelatedGuides(client, submittedRelatedSlugs, [slug]);
      if ("failure" in related) return related;
      const { relatedSlugs } = related;
      const snapshot = { slug, title, summary, topicSlug, topicSlugs, ...content, keywords, relatedSlugs, audience };
      if (await hasMissingImage(client, content.body)) return { failure: missingImage };

      const result = await client.query(
        `INSERT INTO articles (slug, title, summary, topic_slug, published, body, body_text, updated,
                               author_id, last_editor_id, published_at, owner_id, review_due_on, keywords, audience)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, statement_timestamp(), $8, $8,
                 CASE WHEN $5 THEN statement_timestamp() END, $9, $10, $11, $12)
         ON CONFLICT (slug) DO NOTHING`,
        [slug, title, summary, topicSlug, published, JSON.stringify(content.body), content.bodyText,
          session.id, ownerId ?? null, reviewDueOn ?? null, keywords, audience],
      );
      if (result.rowCount !== 1) return { failure: slugConflict };
      await saveTopicMemberships(client, slug, topicSlugs);
      await saveRelatedGuides(client, slug, relatedSlugs);
      const revisionId = await recordRevision(client, slug, snapshot, published ? "published" : "draft", session.id);
      await recordAudit(client, auditActor(session), {
        action: "article.created",
        entityId: slug,
        entityLabel: title,
        details: {
          published,
          topics: articleTopicList(snapshot),
          ...(audience !== defaultArticleAudience ? { audience } : {}),
          owner: await accountName(client, ownerId),
          reviewDueOn: reviewDueOn ?? null,
          revisionId,
        },
      });
      if (intent === "submit-review") {
        await requestReview(client, session, slug, title, false);
        return { slug, notice: "submitted" };
      }
      const publicTopics = published ? await affectedTopicRoutes(client, topicSlugs) : undefined;
      return { slug, notice: published ? "published" : "1", publicTopics };
    });
  } catch (error) {
    if (isSlugConflict(error)) return slugConflict;
    log("error", "Article insert failed.", { error });
    return saveFailed;
  }
  return finishChange(change);
}

export async function updateArticle(_previous: ArticleActionState, form: FormData): Promise<ArticleActionState> {
  const session = await readAdminSession();
  if (session === undefined) return sessionUnavailable;
  if (!session) return signIn;

  const version = editVersion(form);
  if ("error" in version) return version;

  const { slug: originalSlug, updatedToken, draftToken } = version;
  const parsed = validateArticle(form, originalSlug);
  if ("fieldErrors" in parsed) return { ...parsed, error: parsed.fieldErrors.reviewToken };

  const { slug, title, summary, topicSlug, topicSlugs, published, content, intent, ownerId, reviewDueOn, reviewToken } = parsed.data;
  const forbidden = roleFailure(session, parsed.data);
  if (forbidden) return forbidden;
  const submits = intent === "submit-review";
  let change: Change;
  try {
    change = await withTransaction(async (client) => {
      const failure = await lockSelectedTopics(client, topicSlugs);
      if (failure) return { failure };
      const locked = await lockArticleForChange(client, originalSlug, updatedToken, draftToken);
      if ("failure" in locked) return locked;
      const { prior, draft } = locked;
      if (reviewToken !== null && prior.reviewToken !== reviewToken) return { failure: staleReview };
      if (prior.published && intent === "apply" && !published) {
        return { failure: { error: "Use Unpublish to remove this article from the public knowledge base." } };
      }
      const use = await slugUse(client, slug, originalSlug);
      if (use !== "free") return { failure: slugFailure(use) };
      const ownershipFailure = await validateOwner(client, ownerId, session.id, originalSlug);
      if (ownershipFailure) return { failure: ownershipFailure };

      const source = content ?? draft ?? prior;
      // A form without the keywords field keeps the ones being edited, like a form without the body.
      const keywords = parsed.data.keywords ?? (draft ?? prior).keywords;
      const audience = parsed.data.audience ?? (draft ?? prior).audience;
      // Related guides go through the working draft like the topics, and the same way keep the ones
      // being edited when the form leaves them out.
      const related = await lockRelatedGuides(
        client, parsed.data.relatedSlugs ?? (draft ?? prior).relatedSlugs, [originalSlug, slug],
      );
      if ("failure" in related) return related;
      const { relatedSlugs } = related;
      const snapshot = {
        slug, title, summary, topicSlug, topicSlugs, body: source.body, bodyText: source.bodyText, keywords, relatedSlugs, audience,
      };
      const savesWorkingDraft = prior.published && intent !== "apply";
      // Checked on the content being published or submitted, which is the working draft or the
      // article itself when the form leaves the body out.
      const templateText = templateTextRefusal(snapshot.body, { publishes: published && !savesWorkingDraft, submits });
      const actor = auditActor(session);
      const review = await reviewChanges(client, originalSlug, ownerId, reviewDueOn);
      const recordReview = async (articleSlug: string, label: string) => {
        if (review) {
          await recordAudit(client, actor, {
            action: "article.review_settings_changed", entityId: articleSlug, entityLabel: label, details: review,
          });
        }
      };
      // Saving without publishing: a live article keeps its working draft, and a draft stays a draft.
      // An unpublished article that still has a working draft (kept by Unpublish) takes the full
      // save, which merges that draft into the article and clears it.
      const reviewOnly = savesWorkingDraft
        ? sameSnapshot(snapshot, draft ?? prior)
        : !prior.published && !published && intent !== "apply" && !draft && sameSnapshot(snapshot, prior);
      if (reviewOnly) {
        // Only the review settings changed, so leave the content, the last editor and history alone.
        await saveReviewSettings(client, originalSlug, ownerId, reviewDueOn);
        await recordReview(originalSlug, prior.title);
        if (!submits) return { slug: originalSlug, notice: "1" };
        // A live article with no working draft has nothing to publish.
        if (prior.published && !draft) return { failure: nothingToReview };
        if (templateText) return { failure: templateText };
        await requestReview(client, session, originalSlug, snapshot.title, prior.published);
        return { slug: originalSlug, notice: "submitted" };
      }
      if (templateText) return { failure: templateText };
      if (await hasMissingImage(client, snapshot.body)) return { failure: missingImage };

      await recordBaseline(client, prior);
      if (savesWorkingDraft) {
        await saveWorkingDraft(client, originalSlug, snapshot, session.id);
        await saveReviewSettings(client, originalSlug, ownerId, reviewDueOn);
        const revisionId = await recordRevision(client, originalSlug, snapshot, "draft", session.id, { merge: true });
        await recordAudit(client, actor, {
          action: "article.draft_saved",
          entityId: originalSlug,
          entityLabel: snapshot.title,
          details: { ...articleChanges(draft ?? prior, snapshot, { slug: true, topics: true }), workingDraft: true, revisionId },
        });
        await recordReview(originalSlug, snapshot.title);
        if (submits) {
          await requestReview(client, session, originalSlug, snapshot.title, true);
          return { slug: originalSlug, notice: "submitted" };
        }
        return { slug: originalSlug, notice: "working-draft" };
      }

      await applySnapshot(client, originalSlug, snapshot, published, session.id, ownerId, reviewDueOn);
      if (draft) await client.query("DELETE FROM article_working_drafts WHERE article_slug = $1", [slug]);
      const revisionId = await recordRevision(client, slug, snapshot, published ? "published" : "draft", session.id, { merge: true });
      await recordCanonicalChanges(client, actor, prior, snapshot);
      // Publishing approves a student worker's submission, if there is one, and ends it.
      const submittedBy = published ? await clearReviewRequest(client, slug) : null;
      await recordAudit(client, actor, published
        ? {
          action: "article.published",
          entityId: slug,
          entityLabel: title,
          details: {
            ...articleChanges(prior, snapshot),
            firstPublish: !prior.published,
            revisionId,
            ...(submittedBy ? { submittedBy } : {}),
          },
        }
        : { action: "article.draft_saved", entityId: slug, entityLabel: title, details: { ...articleChanges(prior, snapshot), revisionId } });
      await recordReview(slug, title);
      if (submits) {
        await requestReview(client, session, slug, title, false);
        return { slug, notice: "submitted" };
      }
      if (!published) return { slug, notice: "1" };

      return {
        slug,
        notice: "published",
        aliases: [originalSlug, ...await articleAliases(client, slug)],
        publicTopics: await affectedTopicRoutes(client, [...prior.topicSlugs, ...topicSlugs]),
      };
    });
  } catch (error) {
    if (isSlugConflict(error)) return slugConflict;
    log("error", "Article update failed.", { error });
    return saveFailed;
  }
  return finishChange(change);
}

export async function unpublishArticle(_previous: ArticleActionState, form: FormData): Promise<ArticleActionState> {
  const session = await readAdminSession();
  if (session === undefined) return sessionUnavailable;
  if (!session) return signIn;
  if (!canPublish(session.role)) return { error: "Only editors and administrators can unpublish articles." };

  const version = editVersion(form);
  if ("error" in version) return version;
  const { slug, updatedToken, draftToken } = version;
  let change: Change;
  try {
    change = await withTransaction(async (client) => {
      const locked = await lockArticleForChange(client, slug, updatedToken, draftToken);
      if ("failure" in locked) return locked;
      const { prior } = locked;
      if (!prior.published) return { failure: { error: "This article is already a draft." } };

      await recordBaseline(client, prior);
      await client.query(
        `UPDATE articles SET published = false, last_editor_id = $2,
                             updated = GREATEST(statement_timestamp(), updated + interval '1 microsecond')
         WHERE slug = $1`,
        [slug, session.id],
      );
      const revisionId = await recordRevision(client, slug, prior, "draft", session.id);
      await recordAudit(client, auditActor(session), {
        action: "article.unpublished", entityId: slug, entityLabel: prior.title, details: { revisionId },
      });

      return {
        slug,
        notice: "unpublished",
        aliases: await articleAliases(client, slug),
        publicTopics: await affectedTopicRoutes(client, prior.topicSlugs),
      };
    });
  } catch (error) {
    log("error", "Article unpublish failed.", { error });
    return { error: "The article could not be unpublished. Try again." };
  }
  return finishChange(change);
}

export async function discardWorkingDraft(_previous: ArticleActionState, form: FormData): Promise<ArticleActionState> {
  const session = await readAdminSession();
  if (session === undefined) return sessionUnavailable;
  if (!session) return signIn;

  const version = editVersion(form);
  if ("error" in version) return version;
  const { slug, updatedToken, draftToken } = version;
  if (!draftToken) return { error: "Reload this page before changing the working draft." };

  let change: Change;
  try {
    change = await withTransaction(async (client) => {
      const locked = await lockArticleForChange(client, slug, updatedToken, draftToken);
      if ("failure" in locked) return locked;
      const { prior, draft } = locked;
      // Who alone has saved the draft, not who saved it last: anyone may save a draft, so saving
      // someone else's mustn't let a student worker throw it away.
      if (!canPublish(session.role) && draft.soleEditorId !== session.id) {
        return { failure: { error: studentDiscardForbidden } };
      }

      await client.query("DELETE FROM article_working_drafts WHERE article_slug = $1", [slug]);
      // Revision history is the only way back to a discarded draft, so the next save starts a new revision.
      await closeRevisionMerge(client, slug);
      // A submission or returned note was about the draft, so it goes too.
      await clearReviewRequest(client, slug);
      await recordAudit(client, auditActor(session), {
        action: "article.draft_discarded",
        entityId: slug,
        entityLabel: prior.title,
        details: { changed: articleChanges(prior, draft, { slug: true, topics: true }).changed },
      });
      return { slug, notice: "discarded-draft" };
    });
  } catch (error) {
    log("error", "Working draft discard failed.", { error });
    return { error: "The working draft could not be discarded. Try again." };
  }
  return finishChange(change);
}

export async function restoreArticleRevision(_previous: ArticleActionState, form: FormData): Promise<ArticleActionState> {
  const session = await readAdminSession();
  if (session === undefined) return sessionUnavailable;
  if (!session) return signIn;
  const version = editVersion(form);
  if ("error" in version) return version;
  const revisionId = validateArticleRevisionId(form);
  if (!revisionId) return { error: "Choose an existing article revision." };
  const { slug, updatedToken, draftToken } = version;
  let change: Change;
  try {
    change = await withTransaction(async (client) => {
      const revision = await readRevisionSnapshot(client, slug, revisionId);
      if (!revision) return { failure: { error: "This revision is no longer available." } };
      const failure = await lockSelectedTopics(client, revision.topicSlugs);
      if (failure) return { failure: { error: "This revision refers to a topic that has been removed." } };
      const locked = await lockArticleForChange(client, slug, updatedToken, draftToken);
      if ("failure" in locked) return locked;
      const { prior, draft } = locked;

      if (await hasMissingImage(client, revision.body)) {
        return { failure: { error: "This revision uses an uploaded image that is no longer available." } };
      }

      const restoredSlug = await slugUse(client, revision.slug, slug) === "free" ? revision.slug : slug;
      // The database keeps revisions' related guides current, so each is an article; lock them as a
      // save does, and leave out the article itself, which can't be its own related guide.
      const related = await lockRelatedGuides(client, revision.relatedSlugs, [slug, restoredSlug]);
      if ("failure" in related) {
        return { failure: { error: "This revision refers to a related guide that has been deleted." } };
      }
      const { relatedSlugs } = related;
      const snapshot = { ...revision, slug: restoredSlug, relatedSlugs };
      const restoreWorkingDraft = prior.published || draft !== null;
      if (restoreWorkingDraft) {
        await saveWorkingDraft(client, slug, snapshot, session.id);
      } else {
        await applySnapshot(client, slug, snapshot, false, session.id);
      }
      const canonicalSlug = restoreWorkingDraft ? slug : restoredSlug;
      const restoredRevisionId = await recordRevision(client, canonicalSlug, snapshot, "restored", session.id);
      const actor = auditActor(session);
      const before = restoreWorkingDraft ? draft ?? prior : prior;
      if (!restoreWorkingDraft) await recordCanonicalChanges(client, actor, prior, snapshot);
      await recordAudit(client, actor, {
        action: "article.revision_restored",
        entityId: canonicalSlug,
        entityLabel: snapshot.title,
        details: {
          ...articleChanges(before, snapshot, { slug: restoreWorkingDraft, topics: restoreWorkingDraft }),
          revisionId,
          restoredRevisionId,
          workingDraft: restoreWorkingDraft,
        },
      });
      return { slug: canonicalSlug, notice: "restored" };
    });
  } catch (error) {
    log("error", "Article revision restore failed.", { error });
    return { error: "The revision could not be restored. Try again." };
  }
  return finishChange(change);
}

/**
 * Copies an article into a new private draft called "<title> (copy)", at the first free URL of
 * `<slug>-copy`, `<slug>-copy-2` and so on, and opens it in the editor. The copy takes the title,
 * summary, topics, body, search keywords, related guides and audience of the working draft if there is one, else of the
 * article itself, which the form's tokens pin to what the dialog described. It starts its own
 * history: the review owner, due date and last review, any review request, the revisions, old URLs,
 * feedback and audit events stay with the source. Uploaded images are shared by ID, as they are
 * between revisions. Anyone who can create articles may duplicate one, student workers included,
 * since the copy is never published.
 */
export async function duplicateArticle(_previous: ArticleActionState, form: FormData): Promise<ArticleActionState> {
  const session = await readAdminSession();
  if (session === undefined) return sessionUnavailable;
  if (!session) return signIn;

  const version = editVersion(form, "slug");
  if ("error" in version) return version;
  const { slug: sourceSlug, updatedToken, draftToken } = version;
  let change: Change;
  try {
    change = await withTransaction(async (client) => {
      // Topics lock before the slug namespace and the article, as in every other article change, so
      // read which topics the copy needs first. The token checks below catch a save in between.
      const { rows: [peek] } = await client.query<{ topicSlugs: string[] }>(
        `SELECT COALESCE(d.topic_slugs, ARRAY(
                  SELECT m.topic_slug FROM article_topic_memberships m WHERE m.article_slug = a.slug
                  ORDER BY (m.topic_slug = a.topic_slug) DESC, m.topic_slug
                )) AS "topicSlugs"
         FROM articles a LEFT JOIN article_working_drafts d ON d.article_slug = a.slug WHERE a.slug = $1`,
        [sourceSlug],
      );
      if (!peek) return { failure: { error: staleArticle } };
      if (await lockSelectedTopics(client, peek.topicSlugs)) {
        return { failure: { error: "This article refers to a topic that has been removed. Reload the page before trying again." } };
      }
      const locked = await lockArticleForChange(client, sourceSlug, updatedToken, draftToken);
      if ("failure" in locked) return locked;
      const { prior, draft } = locked;
      const source = draft ?? prior;
      if (!isDeepStrictEqual(source.topicSlugs, peek.topicSlugs)) return { failure: { error: staleArticle } };
      if (await hasMissingImage(client, source.body)) {
        return { failure: { error: "This article uses an uploaded image that is no longer available. Remove it from the article, then duplicate it again." } };
      }

      const { rows: [free] } = await client.query<{ slug: string }>(
        `SELECT c.slug FROM unnest($1::text[]) WITH ORDINALITY AS c(slug, n)
         WHERE NOT EXISTS (SELECT 1 FROM articles a WHERE a.slug = c.slug)
           AND NOT EXISTS (SELECT 1 FROM article_slug_redirects r WHERE r.old_slug = c.slug)
         ORDER BY c.n LIMIT 1`,
        [duplicateSlugCandidates(sourceSlug)],
      );
      if (!free) {
        return { failure: { error: "Too many copies of this article already use its URL. Rename or remove some of them, then try again." } };
      }
      const copy: ArticleSnapshot = {
        slug: free.slug,
        title: duplicateTitle(source.title),
        summary: source.summary,
        topicSlug: source.topicSlug,
        topicSlugs: source.topicSlugs,
        body: source.body,
        bodyText: source.bodyText,
        keywords: source.keywords,
        relatedSlugs: source.relatedSlugs,
        audience: source.audience,
      };
      if ("failure" in await lockRelatedGuides(client, copy.relatedSlugs)) return { failure: { error: staleArticle } };
      const result = await client.query(
        `INSERT INTO articles (slug, title, summary, topic_slug, published, body, body_text, keywords, audience, updated, author_id, last_editor_id)
         VALUES ($1, $2, $3, $4, false, $5::jsonb, $6, $7, $8, statement_timestamp(), $9, $9)
         ON CONFLICT (slug) DO NOTHING`,
        [copy.slug, copy.title, copy.summary, copy.topicSlug, JSON.stringify(copy.body), copy.bodyText, copy.keywords, copy.audience, session.id],
      );
      if (result.rowCount !== 1) return { failure: saveFailed };
      await saveTopicMemberships(client, copy.slug, copy.topicSlugs);
      await saveRelatedGuides(client, copy.slug, copy.relatedSlugs);
      const revisionId = await recordRevision(client, copy.slug, copy, "draft", session.id);
      await recordAudit(client, auditActor(session), {
        action: "article.duplicated",
        entityId: copy.slug,
        entityLabel: copy.title,
        details: {
          sourceSlug,
          sourceTitle: prior.title,
          copied: duplicateSource({ published: prior.published, hasWorkingDraft: draft !== null }),
          topics: articleTopicList(copy),
          revisionId,
        },
      });
      return { slug: copy.slug, notice: "duplicated" };
    });
  } catch (error) {
    log("error", "Article duplicate failed.", { error });
    return { error: "The article could not be duplicated. Try again." };
  }
  return finishChange(change);
}

/**
 * Moves an article to the trash: it is unpublished at once and treated as gone everywhere, with its
 * history, working draft, redirects, topics, feedback and images kept, so an administrator can
 * restore it for TRASH_RETENTION_DAYS days. Administrators only.
 */
export async function trashArticle(_previous: ArticleActionState, form: FormData): Promise<ArticleActionState> {
  const session = await readAdminSession();
  if (session === undefined) return sessionUnavailable;
  if (session === null) return signIn;
  if (session.role !== "admin") return { error: "Only administrators can move articles to the trash." };

  const version = editVersion(form, "slug");
  if ("error" in version) return version;

  const { slug, updatedToken, draftToken } = version;
  let change: Change;
  try {
    change = await withTransaction(async (client) => {
      const locked = await lockArticleForChange(client, slug, updatedToken, draftToken, {
        trashed: { error: "This article is already in the trash." },
      });
      if ("failure" in locked) return locked;
      const { prior, draft } = locked;
      const aliases = await articleAliases(client, slug);
      await client.query(
        `UPDATE articles
         SET was_published = published, published = false, deleted_at = statement_timestamp(), deleted_by = $2
         WHERE slug = $1`,
        [slug, session.id],
      );
      await recordAudit(client, auditActor(session), {
        action: "article.trashed",
        entityId: slug,
        entityLabel: prior.title,
        details: { wasPublished: prior.published, topics: articleTopicList(prior), workingDraft: draft !== null },
      });
      return { slug, notice: "trashed", aliases, publicTopics: await affectedTopicRoutes(client, prior.topicSlugs) };
    });
  } catch (error) {
    log("error", "Moving the article to the trash failed.", { error });
    return { error: "The article could not be moved to the trash. Try again." };
  }
  if ("failure" in change) return change.failure;

  // Trashing is a good moment to remove articles whose time in the trash is up. It is best effort:
  // the article is already in the trash, and the next visit to Trash tries again.
  try {
    await purgeExpiredTrash();
  } catch (error) {
    log("error", "Expired articles in the trash could not be deleted.", { error });
  }

  if (change.publicTopics) refreshArticle(slug, change.publicTopics, change.aliases ?? []);
  revalidatePath("/admin");
  revalidatePath("/admin/topics");
  revalidatePath("/admin/users");
  revalidatePath("/admin/trash");
  redirect("/admin?trashed=1");
}
