import "server-only";
import { isDeepStrictEqual } from "node:util";
import type { JSONContent } from "@tiptap/core";
import type { PoolClient } from "pg";
import {
  auditActions,
  canMergeDraftSave,
  mergeDraftSaveDetails,
  sanitizeAuditDetails,
  scrubAuditText,
  type AuditAction,
  type AuditDetails,
} from "@/lib/audit-events";
import { withTransaction } from "@/lib/postgres";

/** Who made a change: a signed-in account, or null for a change the app makes itself. */
export type AuditActor = { id: string; displayName: string; role: "admin" | "editor" } | null;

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

type LatestRow = { id: string; action: string; actorId: string | null; lastOccurredAt: Date; details: AuditDetails; now: Date };

/**
 * Records an event with `client`, inside the caller's transaction: the change and its event commit
 * together, and if the event can't be written the error rolls the change back. A draft save
 * updates the same person's previous draft save of the article instead of adding a row, when that
 * save was the article's latest event and at most AUDIT_DRAFT_MERGE_MINUTES ago.
 */
export async function recordAudit(client: PoolClient, actor: AuditActor, event: AuditEvent): Promise<void> {
  const entityType = auditActions[event.action].entity;
  const entityId = event.entityId ?? null;
  const entityLabel = label(event.entityLabel);
  const details = sanitizeAuditDetails(event.details ?? {});

  if (event.action === "article.draft_saved" && entityId !== null && actor !== null) {
    // The article row is locked by the save, so concurrent saves of one article queue here.
    const { rows: [latest] } = await client.query<LatestRow>(
      `SELECT id::text, action, actor_id::text AS "actorId", details,
              COALESCE(last_occurred_at, occurred_at) AS "lastOccurredAt", statement_timestamp() AS now
       FROM audit_events WHERE entity_type = $1 AND entity_id = $2
       ORDER BY occurred_at DESC, id DESC LIMIT 1 FOR UPDATE`,
      [entityType, entityId],
    );
    if (latest && canMergeDraftSave(latest, actor.id, latest.now)) {
      await client.query(
        `UPDATE audit_events
         SET repeat_count = repeat_count + 1, last_occurred_at = statement_timestamp(),
             entity_label = $2, details = $3::jsonb
         WHERE id = $1`,
        [latest.id, entityLabel, JSON.stringify(sanitizeAuditDetails(mergeDraftSaveDetails(latest.details, details)))],
      );
      return;
    }
  }

  await client.query(
    `INSERT INTO audit_events (actor_id, actor_name, actor_role, action, entity_type, entity_id, entity_label, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
    [actor?.id ?? null, actor ? label(actor.displayName) ?? "Unnamed account" : null, actor?.role ?? null,
      event.action, entityType, entityId, entityLabel, JSON.stringify(details)],
  );
}

/** Records an event in a transaction of its own, for actions that change nothing, such as an export. */
export function recordAuditNow(actor: AuditActor, event: AuditEvent): Promise<void> {
  return withTransaction((client) => recordAudit(client, actor, event));
}

/** The audit actor for a signed-in session. */
export function auditActor(session: { id: string; displayName: string; role: "admin" | "editor" }): AuditActor {
  return { id: session.id, displayName: session.displayName, role: session.role };
}

/** The audit actor for an account ID, read with `client`. Throws if the account doesn't exist. */
export async function auditActorById(client: PoolClient, id: string): Promise<AuditActor> {
  const { rows: [account] } = await client.query<{ displayName: string; role: "admin" | "editor" }>(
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
};

/** The primary topic, then the additional topics in name order. */
export function articleTopicList({ topicSlug, topicSlugs }: Pick<ArticleFields, "topicSlug" | "topicSlugs">) {
  return [topicSlug, ...[...new Set(topicSlugs.filter((slug) => slug !== topicSlug))].sort()];
}

/**
 * What changed between two versions of an article, as audit details: the names of the changed
 * fields, the old and new title, and with the options the old and new URL slug and topics. The
 * summary and body are named but never copied: a body change is recorded as "content".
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
  return { changed, ...details };
}

/** Whether the primary or additional topics differ. */
export function topicsDiffer(before: ArticleFields, after: ArticleFields) {
  return !isDeepStrictEqual(articleTopicList(before), articleTopicList(after));
}
