import "server-only";
import { isDeepStrictEqual } from "node:util";
import type { JSONContent } from "@tiptap/core";
import type { PoolClient } from "pg";
import type { ArticleAudience } from "@/lib/article-audience";
import { versionToken } from "@/lib/admin/version-token";

export type ArticleSnapshot = {
  slug: string;
  title: string;
  summary: string;
  topicSlug: string;
  topicSlugs: string[];
  body: JSONContent | null;
  bodyText: string;
  /** Search keywords, which readers never see. */
  keywords: string[];
  /** The related guides' current slugs, in the order the article lists them. */
  relatedSlugs: string[];
  /** Who the article is written for: a label, never access control. */
  audience: ArticleAudience;
};

export type LockedArticle = ArticleSnapshot & {
  updatedToken: string;
  reviewToken: string;
  published: boolean;
  lastEditorId: string | null;
};

export type WorkingDraft = ArticleSnapshot & { updatedToken: string; soleEditorId: string | null };

const snapshotFields = 'slug, title, summary, topic_slug AS "topicSlug", body, body_text AS "bodyText", keywords, audience';
const topicSlugsField = 'topic_slugs AS "topicSlugs"';
// Working drafts and revisions keep their related guides in a column; the live article's are rows.
const relatedSlugsField = 'related_slugs AS "relatedSlugs"';
const liveRelatedSlugs = `ARRAY(SELECT g.related_slug FROM article_related_guides g
  WHERE g.article_slug = articles.slug ORDER BY g.position) AS "relatedSlugs"`;
const updatedVersion = versionToken("updated");

/**
 * SQL for the topics of the article row `alias`, a trusted table alias: its primary topic first,
 * then its additional topics by slug, the order snapshots and revisions keep them in.
 */
export function topicSlugsOf(alias: string) {
  return `ARRAY(
    SELECT m.topic_slug FROM article_topic_memberships m WHERE m.article_slug = ${alias}.slug
    ORDER BY (m.topic_slug = ${alias}.topic_slug) DESC, m.topic_slug
  )`;
}

/**
 * Locks an article for a change and returns it, or null if it is gone or `updatedToken` is out of
 * date, or "trashed" if it is in the trash: every change refuses a trashed article, whatever the
 * token, so the editor learns why.
 */
export async function readLockedArticle(
  client: PoolClient,
  slug: string,
  updatedToken: string,
): Promise<LockedArticle | "trashed" | null> {
  const { rows: [article] } = await client.query<Omit<LockedArticle, "topicSlugs"> & { trashed: boolean }>(
    `SELECT ${snapshotFields}, ${liveRelatedSlugs}, ${updatedVersion} AS "updatedToken", review_version::text AS "reviewToken",
            published, last_editor_id AS "lastEditorId", deleted_at IS NOT NULL AS trashed
     FROM articles WHERE slug = $1 FOR UPDATE`,
    [slug],
  );
  if (!article) return null;
  const { trashed, ...locked } = article;
  if (trashed) return "trashed";
  if (locked.updatedToken !== updatedToken) return null;

  // Read after the row lock, so a save this one waited for has its topics in the list.
  const { rows: [{ topicSlugs }] } = await client.query<{ topicSlugs: string[] }>(
    `SELECT ${topicSlugsOf("a")} AS "topicSlugs" FROM articles a WHERE a.slug = $1`,
    [slug],
  );
  return { ...locked, topicSlugs };
}

/** Read after locking the canonical row so the draft check sees any prior save. */
export async function readWorkingDraft(client: PoolClient, slug: string) {
  const { rows: [draft] } = await client.query<WorkingDraft>(
    `SELECT ${snapshotFields}, ${topicSlugsField}, ${relatedSlugsField}, ${updatedVersion} AS "updatedToken", sole_editor_id AS "soleEditorId"
     FROM article_working_drafts WHERE article_slug = $1`,
    [slug],
  );
  return draft ?? null;
}

export async function readRevisionSnapshot(client: PoolClient, slug: string, id: string) {
  const { rows: [revision] } = await client.query<ArticleSnapshot>(
    `SELECT ${snapshotFields}, ${topicSlugsField}, ${relatedSlugsField} FROM article_revisions WHERE article_slug = $1 AND id = $2`,
    [slug, id],
  );
  return revision ?? null;
}

/**
 * Whether two snapshots hold the same content. Bodies are compared as JSON values, since jsonb
 * reorders object keys, additional topics in any order, and related guides in their order, which
 * readers see.
 */
export function sameSnapshot(a: ArticleSnapshot, b: ArticleSnapshot) {
  const additional = (snapshot: ArticleSnapshot) => [...new Set(snapshot.topicSlugs.slice(1))].sort();
  return a.slug === b.slug && a.title === b.title && a.summary === b.summary && a.topicSlug === b.topicSlug
    && a.topicSlugs[0] === b.topicSlugs[0] && isDeepStrictEqual(additional(a), additional(b))
    && a.bodyText === b.bodyText && isDeepStrictEqual(a.body, b.body) && isDeepStrictEqual(a.keywords, b.keywords)
    && isDeepStrictEqual(a.relatedSlugs, b.relatedSlugs) && a.audience === b.audience;
}

function snapshotValues(snapshot: ArticleSnapshot) {
  const { slug, title, summary, topicSlug, topicSlugs, body, bodyText, keywords, relatedSlugs, audience } = snapshot;
  return [slug, title, summary, topicSlug, topicSlugs, JSON.stringify(body), bodyText, keywords, relatedSlugs, audience];
}

/**
 * Saves the article's working draft, starting one if there is none. sole_editor_id keeps who
 * started it until somebody else saves it: student workers may discard only drafts that are
 * theirs alone, and saving someone else's draft mustn't make it theirs.
 */
export async function saveWorkingDraft(client: PoolClient, slug: string, snapshot: ArticleSnapshot, editorId: string) {
  await client.query(
    `INSERT INTO article_working_drafts AS draft
       (article_slug, slug, title, summary, topic_slug, topic_slugs, body, body_text, keywords, related_slugs, audience,
        last_editor_id, sole_editor_id, updated)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $12, $12, statement_timestamp())
     ON CONFLICT (article_slug) DO UPDATE SET
       slug = excluded.slug, title = excluded.title, summary = excluded.summary,
       topic_slug = excluded.topic_slug, topic_slugs = excluded.topic_slugs,
       body = excluded.body, body_text = excluded.body_text, keywords = excluded.keywords,
       related_slugs = excluded.related_slugs, audience = excluded.audience, last_editor_id = excluded.last_editor_id,
       sole_editor_id = CASE WHEN draft.sole_editor_id = excluded.sole_editor_id THEN draft.sole_editor_id END,
       updated = GREATEST(excluded.updated, draft.updated + interval '1 microsecond')`,
    [slug, ...snapshotValues(snapshot), editorId],
  );
}

// Draft saves by the same editor this close together update one revision,
// until an hour has passed since that revision's first save.
const draftMergeWindow = "10 minutes";
const draftMergeSpan = "1 hour";

/**
 * Records a revision. With `merge`, a draft save updates the latest revision in place when that
 * revision is also a mergeable draft by the same editor from the last few minutes whose first
 * save was within the last hour. Published, unpublish, restore and baseline revisions are always
 * inserted and are never merged into. Returns the ID of the revision written or updated.
 */
export async function recordRevision(
  client: PoolClient,
  articleSlug: string,
  snapshot: ArticleSnapshot,
  kind: "draft" | "published" | "restored",
  editorId: string,
  { merge = false }: { merge?: boolean } = {},
): Promise<string> {
  const mergeable = merge && kind === "draft";
  if (mergeable) {
    const { rows: [merged] } = await client.query<{ id: string }>(
      `WITH latest AS (
         SELECT id, kind, mergeable, editor_id, created_at, merged_since FROM article_revisions
         WHERE article_slug = $1 ORDER BY created_at DESC, id DESC LIMIT 1 FOR UPDATE
       )
       UPDATE article_revisions r
       SET slug = $2, title = $3, summary = $4, topic_slug = $5, topic_slugs = $6,
           body = $7::jsonb, body_text = $8, keywords = $9, related_slugs = $10, audience = $11,
           created_at = GREATEST(statement_timestamp(), latest.created_at)
       FROM latest
       WHERE r.id = latest.id AND latest.kind = 'draft' AND latest.mergeable AND latest.editor_id = $12
         AND latest.created_at > statement_timestamp() - $13::interval
         AND latest.merged_since > statement_timestamp() - $14::interval
       RETURNING r.id::text`,
      [articleSlug, ...snapshotValues(snapshot), editorId, draftMergeWindow, draftMergeSpan],
    );
    if (merged) return merged.id;
  }

  const { rows: [inserted] } = await client.query<{ id: string }>(
    `INSERT INTO article_revisions
       (article_slug, slug, title, summary, topic_slug, topic_slugs, body, body_text, keywords, related_slugs, audience,
        kind, published, editor_id, mergeable, merged_since)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $12, $13, $14, $15, CASE WHEN $15 THEN statement_timestamp() END)
     RETURNING id::text`,
    [articleSlug, ...snapshotValues(snapshot), kind, kind === "published", editorId, mergeable],
  );
  return inserted.id;
}

/**
 * Stops the article's next draft save from merging into its latest revision, so a draft that was
 * just discarded, or returned with a note, stays in Revision history as it was. Call with the
 * article row locked.
 */
export async function closeRevisionMerge(client: PoolClient, articleSlug: string) {
  await client.query("UPDATE article_revisions SET mergeable = false WHERE article_slug = $1 AND mergeable", [articleSlug]);
}

/** Seed files and other SQL loads add articles with no revision; capture one before the first change. */
export async function recordBaseline(client: PoolClient, article: LockedArticle) {
  await client.query(
    `INSERT INTO article_revisions
       (article_slug, slug, title, summary, topic_slug, topic_slugs, body, body_text, keywords, related_slugs, audience,
        kind, published, editor_id, created_at)
     SELECT $1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, 'baseline', $12, $13, $14
     WHERE NOT EXISTS (SELECT 1 FROM article_revisions WHERE article_slug = $1)`,
    [article.slug, ...snapshotValues(article), article.published, article.lastEditorId, article.updatedToken],
  );
}

/** Captures articles with no history yet, for example before an import overwrites them. */
export async function recordBaselines(client: PoolClient, slugs: string[]) {
  await client.query(
    `INSERT INTO article_revisions
       (article_slug, slug, title, summary, topic_slug, topic_slugs, body, body_text, keywords, related_slugs, audience,
        kind, published, editor_id, created_at)
     SELECT a.slug, a.slug, a.title, a.summary, a.topic_slug, ${topicSlugsOf("a")},
            a.body, a.body_text, a.keywords,
            ARRAY(SELECT g.related_slug FROM article_related_guides g WHERE g.article_slug = a.slug ORDER BY g.position),
            a.audience, 'baseline', a.published, a.last_editor_id, a.updated
     FROM articles a
     WHERE a.slug = ANY($1::text[])
       AND NOT EXISTS (SELECT 1 FROM article_revisions r WHERE r.article_slug = a.slug)`,
    [slugs],
  );
}

export async function articleAliases(client: PoolClient, slug: string) {
  const { rows } = await client.query<{ oldSlug: string }>(
    'SELECT old_slug AS "oldSlug" FROM article_slug_redirects WHERE article_slug = $1', [slug],
  );
  return rows.map(({ oldSlug }) => oldSlug);
}
