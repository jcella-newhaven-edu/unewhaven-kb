import "server-only";
import { isDeepStrictEqual } from "node:util";
import type { JSONContent } from "@tiptap/core";
import type { PoolClient } from "pg";
import type { AdminRole } from "@/lib/admin/roles";
import type { ArticleAudience } from "@/lib/article-audience";
import {
  AUDIT_DRAFT_MERGE_SPAN_MINUTES,
  auditActions,
  canMergeDraftSave,
  mergeDraftSaveDetails,
  sanitizeAuditDetails,
  scrubAuditText,
  untitledAuditTopics,
  withAuditTopicTitles,
  type AuditAction,
  type AuditDetails,
} from "@/lib/audit-events";

/** Who made a change: a signed-in account, or null for a change the app makes itself. */
export type AuditActor = { id: string; displayName: string; role: AdminRole } | null;

export type AuditEvent = {
  action: AuditAction;
  /** The article or topic slug, alert or account ID, or image ID the event is about. */
  entityId?: string | null;
  /** The entity's title at the time, such as the article title or the alert message. */
  entityLabel?: string | null;
  /**
   * Field names and short values only. sanitizeAuditDetails() drops anything that looks like a
   * secret, token, email address, IP address or article body, and caps the rest.
   */
  details?: Record<string, unknown>;
};

const labelMaxLength = 200;

function label(value: string | null | undefined) {
  return value ? scrubAuditText(value.replace(/\s+/g, " ").trim(), labelMaxLength) || null : null;
}

/** What the log calls a person whose display name is empty or only an email address. */
const UNNAMED_ACCOUNT = "Unnamed account";

/**
 * A person's name as the log stores it. When Microsoft Entra sends no name, the account's display
 * name is its email address, which the log never stores: such a person is recorded as
 * UNNAMED_ACCOUNT, and the event's actor or entity ID still identifies the account.
 */
export function auditPersonName(displayName: string | null | undefined) {
  const name = label(displayName);
  // Anything still holding an @ is an address the pattern couldn't fully mask: never keep it.
  if (!name || name.includes("@")) return UNNAMED_ACCOUNT;
  return /[\p{L}\p{N}]/u.test(name.replaceAll("[email]", "")) ? name : UNNAMED_ACCOUNT;
}

type TopicRow = { slug: string; title: string };

/**
 * The current titles of `slugs`, read with `query`: a transaction's client or the pool. Topics that
 * no longer exist are left out.
 */
export async function topicTitles(
  query: (sql: string, values: unknown[]) => Promise<TopicRow[]>,
  slugs: string[],
): Promise<Map<string, string>> {
  if (!slugs.length) return new Map();
  const rows = await query("SELECT slug, title FROM topics WHERE slug = ANY($1::text[])", [slugs]);
  return new Map(rows.map(({ slug, title }) => [slug, title]));
}

/**
 * `details` with the titles of the topics it names, so the log reads "Wi-Fi & Network", not
 * "wifi-network", even after a topic is renamed or deleted. If the titles would make the details
 * too large to keep, they are left as slugs.
 */
async function withTopicTitles(client: PoolClient, details: AuditDetails): Promise<AuditDetails> {
  const slugs = untitledAuditTopics(details);
  if (!slugs.length) return details;
  const titled = sanitizeAuditDetails(withAuditTopicTitles(details, await topicTitles(
    async (sql, values) => (await client.query<TopicRow>(sql, values)).rows,
    slugs,
  )));
  return "omitted" in titled && !("omitted" in details) ? details : titled;
}

type LatestRow = {
  id: string;
  action: string;
  actorId: string | null;
  occurredAt: Date;
  lastOccurredAt: Date;
  importedSince: boolean;
  details: AuditDetails;
  now: Date;
};

/**
 * Records an event with `client`, inside the caller's transaction: the change and its event commit
 * together, and if the event can't be written the error rolls the change back. A draft save
 * updates the same person's previous draft save of the article instead of adding a row, when that
 * save was the article's latest event, at most AUDIT_DRAFT_MERGE_MINUTES ago, began at most
 * AUDIT_DRAFT_MERGE_SPAN_MINUTES ago, and no import changed the article since.
 */
export async function recordAudit(client: PoolClient, actor: AuditActor, event: AuditEvent): Promise<void> {
  const entityType = auditActions[event.action].entity;
  const entityId = event.entityId ?? null;
  const entityLabel = entityType === "account" ? auditPersonName(event.entityLabel) : label(event.entityLabel);
  const details = await withTopicTitles(client, sanitizeAuditDetails(event.details ?? {}));

  if (event.action === "article.draft_saved" && entityId !== null && actor !== null) {
    // The article row is locked by the save, and by an import that changes it, so concurrent saves
    // and imports of one article queue here. An import lists at most AUDIT_IMPORT_SLUG_LIMIT
    // slugs; one that couldn't list them all may have changed this article too.
    const { rows: [latest] } = await client.query<LatestRow>(
      `SELECT e.id::text, e.action, e.actor_id::text AS "actorId", e.details, e.occurred_at AS "occurredAt",
              COALESCE(e.last_occurred_at, e.occurred_at) AS "lastOccurredAt", statement_timestamp() AS now,
              EXISTS (
                SELECT 1 FROM audit_events i
                WHERE i.action = 'content.imported' AND i.occurred_at >= COALESCE(e.last_occurred_at, e.occurred_at)
                  AND (i.details->'articleSlugs' ? $2 OR i.details->'slugsListed' IS DISTINCT FROM 'true'::jsonb)
              ) AS "importedSince"
       FROM audit_events e WHERE e.entity_type = $1 AND e.entity_id = $2
       ORDER BY e.occurred_at DESC, e.id DESC LIMIT 1 FOR UPDATE OF e`,
      [entityType, entityId],
    );
    if (latest && canMergeDraftSave(latest, actor.id, latest.now)) {
      // canMergeDraftSave checked the span at the start of the query above; capping the time here
      // too means a merged event never spans more than AUDIT_DRAFT_MERGE_SPAN_MINUTES.
      await client.query(
        `UPDATE audit_events
         SET repeat_count = repeat_count + 1,
             last_occurred_at = LEAST(statement_timestamp(), occurred_at + make_interval(mins => $4)),
             entity_label = $2, details = $3::jsonb
         WHERE id = $1`,
        [latest.id, entityLabel, JSON.stringify(sanitizeAuditDetails(mergeDraftSaveDetails(latest.details, details))),
          AUDIT_DRAFT_MERGE_SPAN_MINUTES],
      );
      return;
    }
  }

  await client.query(
    `INSERT INTO audit_events (actor_id, actor_name, actor_role, action, entity_type, entity_id, entity_label, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
    [actor?.id ?? null, actor ? auditPersonName(actor.displayName) : null, actor?.role ?? null,
      event.action, entityType, entityId, entityLabel, JSON.stringify(details)],
  );
}

/** The audit actor for a signed-in session. */
export function auditActor(session: { id: string; displayName: string; role: AdminRole }): AuditActor {
  return { id: session.id, displayName: session.displayName, role: session.role };
}

/** The audit actor for an account ID, read with `client`. Throws if the account doesn't exist. */
export async function auditActorById(client: PoolClient, id: string): Promise<AuditActor> {
  const { rows: [account] } = await client.query<{ displayName: string; role: AdminRole }>(
    'SELECT display_name AS "displayName", role FROM admin_accounts WHERE id = $1', [id],
  );
  if (!account) throw new Error("The account making this change no longer exists.");
  return { id, ...account };
}

// Article changes ---------------------------------------------------------------------------------

type ArticleFields = {
  slug: string;
  title: string;
  summary: string;
  topicSlug: string;
  topicSlugs: string[];
  body: JSONContent | null;
  bodyText: string;
  keywords: string[];
  relatedSlugs: string[];
  audience: ArticleAudience;
};

/** The primary topic, then the additional topics in name order. */
export function articleTopicList({ topicSlug, topicSlugs }: Pick<ArticleFields, "topicSlug" | "topicSlugs">) {
  return [topicSlug, ...[...new Set(topicSlugs.filter((slug) => slug !== topicSlug))].sort()];
}

/**
 * What changed between two versions of an article, as audit details: the names of the changed
 * fields, the old and new title, search keywords, related guides (by slug, in order) and audience, and with
 * the options the old and new URL slug and topics. The summary and body are named but never copied: a body change is recorded as
 * "content".
 */
export function articleChanges(
  before: ArticleFields,
  after: ArticleFields,
  { slug = false, topics = false }: { slug?: boolean; topics?: boolean } = {},
) {
  const changed: string[] = [];
  const details: Record<string, unknown> = {};
  if (before.title !== after.title) {
    changed.push("title");
    details.title = { from: before.title, to: after.title };
  }
  if (slug && before.slug !== after.slug) {
    changed.push("slug");
    details.slug = { from: before.slug, to: after.slug };
  }
  if (before.summary !== after.summary) changed.push("summary");
  const beforeTopics = articleTopicList(before);
  const afterTopics = articleTopicList(after);
  if (topics && !isDeepStrictEqual(beforeTopics, afterTopics)) {
    changed.push("topics");
    details.topics = { from: beforeTopics, to: afterTopics };
  }
  if (before.bodyText !== after.bodyText || !isDeepStrictEqual(before.body, after.body)) changed.push("content");
  if (!isDeepStrictEqual(before.keywords, after.keywords)) {
    changed.push("keywords");
    details.keywords = { from: before.keywords, to: after.keywords };
  }
  if (!isDeepStrictEqual(before.relatedSlugs, after.relatedSlugs)) {
    changed.push("relatedGuides");
    details.relatedGuides = { from: before.relatedSlugs, to: after.relatedSlugs };
  }
  if (before.audience !== after.audience) {
    changed.push("audience");
    details.audience = { from: before.audience, to: after.audience };
  }
  return { changed, ...details };
}

/** Whether the primary or additional topics differ. */
export function topicsDiffer(before: ArticleFields, after: ArticleFields) {
  return !isDeepStrictEqual(articleTopicList(before), articleTopicList(after));
}
