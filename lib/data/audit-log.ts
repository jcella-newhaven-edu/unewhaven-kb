import "server-only";
import { requireAdminPage } from "@/lib/admin/access";
import type { AdminRole } from "@/lib/admin/roles";
import {
  AUDIT_DRAFT_MERGE_SPAN_MINUTES,
  AUDIT_PAGE_SIZE,
  AUDIT_RETENTION_DAYS,
  untitledAuditTopics,
  withAuditTopicTitles,
  type ActivityFilters,
  type AuditDetails,
} from "@/lib/audit-events";
import { topicTitles } from "@/lib/admin/audit";
import { log } from "@/lib/log";
import { queryRows } from "@/lib/postgres";
import { wallTimeToDate } from "@/lib/date-format";

export type ActivityEvent = {
  id: string;
  occurredAt: Date;
  /** When a merged draft save last happened; null for an event that happened once. */
  lastOccurredAt: Date | null;
  repeatCount: number;
  actorId: string | null;
  actorName: string | null;
  actorRole: AdminRole | null;
  action: string;
  entityType: string;
  entityId: string | null;
  entityLabel: string | null;
  details: AuditDetails;
  /** The admin page of the article, topic, alert or account, if it still exists. */
  href: string | null;
  /** The article's current slug, for an article that still exists. */
  articleSlug: string | null;
};

export type ActivityPerson = { id: string; name: string };

export type ActivityPage = { events: ActivityEvent[]; hasMore: boolean; people: ActivityPerson[] };


/** Deletes events past AUDIT_RETENTION_DAYS. Runs when an administrator reads the log, never on public pages. */
async function purgeExpiredEvents() {
  try {
    await queryRows(
      "DELETE FROM audit_events WHERE occurred_at < statement_timestamp() - make_interval(days => $1)",
      [AUDIT_RETENTION_DAYS],
    );
  } catch (error) {
    // Reading the log matters more; the next visit tries again.
    log("error", "Expired audit events could not be deleted.", { error });
  }
}

function nextDay(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
}

/**
 * The names an article had, newest first, each with the span of time it was the article's: back
 * through its URL slug changes to its creation. An event recorded under a slug counts as this
 * article's only within that slug's span, so a slug reused by another article after a rename or
 * deletion doesn't mix the two histories. Articles created by an import or before the audit log
 * have no creation event, so their earliest name has no start. A copy made with Duplicate is
 * created by its article.duplicated event.
 */
const articleNames = (slug: string) => `names AS (
  SELECT start.slug, 'infinity'::timestamptz AS until, boundary.occurred_at AS since,
         boundary.action AS boundary, boundary.from_slug, 1 AS depth
  FROM (SELECT ${slug}::text AS slug) start
  LEFT JOIN LATERAL (
    SELECT occurred_at, action, details->'slug'->>'from' AS from_slug FROM audit_events
    WHERE entity_type = 'article' AND entity_id = start.slug
      AND action IN ('article.created', 'article.duplicated', 'article.slug_changed')
    ORDER BY occurred_at DESC, id DESC LIMIT 1
  ) boundary ON true
  UNION ALL
  SELECT n.from_slug, n.since, boundary.occurred_at, boundary.action, boundary.from_slug, n.depth + 1
  FROM names n
  LEFT JOIN LATERAL (
    SELECT occurred_at, action, details->'slug'->>'from' AS from_slug FROM audit_events
    WHERE entity_type = 'article' AND entity_id = n.from_slug AND occurred_at < n.since
      AND action IN ('article.created', 'article.duplicated', 'article.slug_changed')
    ORDER BY occurred_at DESC, id DESC LIMIT 1
  ) boundary ON true
  WHERE n.boundary = 'article.slug_changed' AND n.from_slug IS NOT NULL AND n.depth < 20
)`;

/**
 * Where the article an event is about went next: forward through its URL slug changes after the
 * event to its latest slug, and whether it was deleted permanently there. So an old event links to
 * the article it was about, not to another article that later took the same slug. A slug change
 * after the article was deleted permanently at that slug is another article's that reused the slug,
 * so the article's trail ends at the deletion.
 */
const articleNow = `WITH RECURSIVE moves(slug, at, depth) AS (
    SELECT e.entity_id, e.occurred_at, 0 WHERE e.entity_type = 'article'
    UNION ALL
    SELECT next.entity_id, next.occurred_at, moves.depth + 1
    FROM moves CROSS JOIN LATERAL (
      SELECT c.entity_id, c.occurred_at FROM audit_events c
      WHERE c.action = 'article.slug_changed' AND c.details->'slug'->>'from' = moves.slug AND c.occurred_at > moves.at
        AND NOT EXISTS (
          SELECT 1 FROM audit_events d
          WHERE d.entity_type = 'article' AND d.entity_id = moves.slug AND d.action = 'article.purged'
            AND d.occurred_at >= moves.at AND d.occurred_at < c.occurred_at
        )
      ORDER BY c.occurred_at, c.id LIMIT 1
    ) next
    WHERE moves.depth < 20
  )
  SELECT latest.slug, EXISTS (
    SELECT 1 FROM audit_events d
    WHERE d.entity_type = 'article' AND d.entity_id = latest.slug AND d.action = 'article.purged' AND d.occurred_at >= latest.at
  ) AS deleted
  FROM (SELECT slug, at FROM moves ORDER BY depth DESC LIMIT 1) latest`;

const inArticleSpan = `e.occurred_at >= COALESCE(n.since, '-infinity') AND e.occurred_at < n.until`;

type EventRow = Omit<ActivityEvent, "href" | "articleSlug"> & { linkId: string | null };

function linkFor(entityType: string, id: string | null) {
  if (!id) return null;
  const path = {
    article: "articles", topic: "topics", alert: "alerts", account: "users", synonym: "search-synonyms", getting_started: "getting-started",
  }[entityType];
  return path ? `/admin/${path}/${encodeURIComponent(id)}` : null;
}

/**
 * A page of the audit log, newest first, with the people to filter by. Administrators only. Reading
 * it first deletes events past the retention period.
 */
export async function listActivity(filters: ActivityFilters): Promise<ActivityPage> {
  // Only administrators see the audit log. Editors, including student workers, are sent back to the
  // dashboard, whatever the navigation shows.
  const session = await requireAdminPage("admin");
  await purgeExpiredEvents();

  const values: unknown[] = [];
  const conditions: string[] = [];
  const parameter = (value: unknown) => {
    values.push(value);
    return `$${values.length}`;
  };

  let names = "";
  if (filters.article) {
    names = `WITH RECURSIVE ${articleNames(parameter(filters.article))}`;
    // An import lists the slugs it changed, so it shows in the article's activity too.
    conditions.push(`(
      (e.entity_type = 'article' AND EXISTS (SELECT 1 FROM names n WHERE e.entity_id = n.slug AND ${inArticleSpan}))
      OR (e.action = 'content.imported' AND EXISTS (
        SELECT 1 FROM names n WHERE e.details->'articleSlugs' ? n.slug AND ${inArticleSpan}
      ))
    )`);
  }
  if (filters.topic) conditions.push(`e.entity_type = 'topic' AND e.entity_id = ${parameter(filters.topic)}`);
  if (filters.alert) conditions.push(`e.entity_type = 'alert' AND e.entity_id = ${parameter(filters.alert)}`);
  if (filters.actor === "system") {
    conditions.push("e.actor_id IS NULL AND e.actor_name IS NULL");
  } else if (filters.actor) {
    conditions.push(`e.actor_id = ${parameter(filters.actor)}::uuid`);
  }
  if (filters.action) conditions.push(`e.action = ${parameter(filters.action)}`);
  const from = filters.from && wallTimeToDate(`${filters.from}T00:00`);
  const to = filters.to && wallTimeToDate(`${nextDay(filters.to)}T00:00`);
  // An event matches when its time, or for merged draft saves the span from its first save to its
  // last, overlaps the dates. That span is at most AUDIT_DRAFT_MERGE_SPAN_MINUTES, so the first
  // condition bounds the index scan on occurred_at.
  if (from) {
    const since = parameter(from);
    conditions.push(`e.occurred_at >= ${since}::timestamptz - make_interval(mins => ${parameter(AUDIT_DRAFT_MERGE_SPAN_MINUTES)})`);
    conditions.push(`COALESCE(e.last_occurred_at, e.occurred_at) >= ${since}`);
  }
  if (to) conditions.push(`e.occurred_at < ${parameter(to)}`);

  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const limit = parameter(AUDIT_PAGE_SIZE + 1);
  const offset = parameter((filters.page - 1) * AUDIT_PAGE_SIZE);

  const [rows, people] = await Promise.all([
    queryRows<EventRow>(
      `${names}
       SELECT e.id::text, e.occurred_at AS "occurredAt", e.last_occurred_at AS "lastOccurredAt",
              e.repeat_count AS "repeatCount", e.actor_id::text AS "actorId", e.actor_name AS "actorName",
              e.actor_role AS "actorRole", e.action, e.entity_type AS "entityType", e.entity_id AS "entityId",
              e.entity_label AS "entityLabel", e.details,
              CASE e.entity_type
                WHEN 'article' THEN CASE WHEN NOT moved.deleted THEN COALESCE(a.slug, r.article_slug) END
                WHEN 'topic' THEN t.slug
                WHEN 'alert' THEN s.id::text
                WHEN 'account' THEN account.id::text
                WHEN 'synonym' THEN synonyms.id::text
                WHEN 'getting_started' THEN starter.id::text
              END AS "linkId"
       FROM (
         SELECT e.* FROM audit_events e ${where}
         ORDER BY e.occurred_at DESC, e.id DESC LIMIT ${limit} OFFSET ${offset}
       ) e
       LEFT JOIN LATERAL (${articleNow}) moved ON true
       LEFT JOIN articles a ON a.slug = moved.slug
       LEFT JOIN article_slug_redirects r ON r.old_slug = moved.slug
       LEFT JOIN topics t ON e.entity_type = 'topic' AND t.slug = e.entity_id
       LEFT JOIN site_alerts s ON e.entity_type = 'alert' AND s.id::text = e.entity_id
       LEFT JOIN admin_accounts account ON e.entity_type = 'account' AND account.id::text = e.entity_id
       LEFT JOIN search_synonym_groups synonyms ON e.entity_type = 'synonym' AND synonyms.id::text = e.entity_id
       LEFT JOIN getting_started_groups starter ON e.entity_type = 'getting_started' AND starter.id::text = e.entity_id
       ORDER BY e.occurred_at DESC, e.id DESC`,
      values,
    ),
    // Only accounts in the administrator's own tenant, like the users pages.
    queryRows<ActivityPerson>(
      `SELECT account.id::text, account.display_name AS name
       FROM admin_accounts account
       JOIN admin_accounts viewer ON viewer.id = $1 AND viewer.role = 'admin' AND viewer.tenant_id = account.tenant_id
       ORDER BY lower(account.display_name), account.id`,
      [session.id],
    ),
  ]);

  const shown = rows.slice(0, AUDIT_PAGE_SIZE);
  // Events recorded before topic titles were stored name topics by slug: show their current
  // titles, or the slug for a topic that no longer exists.
  const titles = await topicTitles(queryRows, [...new Set(shown.flatMap(({ details }) => untitledAuditTopics(details)))]);
  const events = shown.map(({ linkId, ...event }) => ({
    ...event,
    details: titles.size ? withAuditTopicTitles(event.details, titles) : event.details,
    href: linkFor(event.entityType, linkId),
    articleSlug: event.entityType === "article" ? linkId : null,
  }));
  return { events, hasMore: rows.length > AUDIT_PAGE_SIZE, people };
}
