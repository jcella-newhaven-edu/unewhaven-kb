// The audit log ("Activity"): which actions are recorded, how their details are cleaned before they
// are stored, when draft saves merge, and how an event reads on the Activity page. Shared by the
// server code that writes events and the admin page that shows them, so it must stay free of
// server-only imports. lib/admin/audit.ts writes events; lib/data/audit-log.ts reads them.

import { duplicateSourceLabel } from "@/lib/admin/article-duplicate";
import { roleLabel } from "@/lib/admin/roles";
import { audienceName, isArticleAudience } from "@/lib/article-audience";
import { isArticleSlug } from "@/lib/admin/validation";
import { formatSiteTime, shortDate } from "@/lib/date-format";
import { GETTING_STARTED_INTRO_MAX, GETTING_STARTED_URL_MAX } from "@/lib/getting-started";
import { isAlertSeverity, severityLabel } from "@/lib/site-alerts";
import { TRASH_RETENTION_DAYS } from "@/lib/trash";

/** Events older than this many days are deleted when an administrator opens the Activity page. */
export const AUDIT_RETENTION_DAYS = 730;
/**
 * A draft save merges into the same person's previous draft save of the article when that save was
 * this recent and nothing else happened to the article since.
 */
const AUDIT_DRAFT_MERGE_MINUTES = 30;
/**
 * A merged draft save covers at most this many minutes, from its first save to its last, like a
 * merged revision. Date filters rely on it to find merged saves with an index.
 */
export const AUDIT_DRAFT_MERGE_SPAN_MINUTES = 60;
/** Events per Activity page. */
export const AUDIT_PAGE_SIZE = 50;
/** The last page the Activity page shows; narrower filters reach anything older. */
export const AUDIT_MAX_PAGE = 100;
/** Slugs listed in an import event. The counts cover the rest. */
export const AUDIT_IMPORT_SLUG_LIMIT = 25;

/** The database checks action names against this pattern (db/migrations/016-audit-log.sql). */
export const AUDIT_ACTION_PATTERN = /^[a-z_]+\.[a-z_]+$/;

/** The database allows only these entity types. */
export const auditEntityTypes = ["article", "topic", "alert", "account", "content", "image", "system", "synonym", "getting_started"] as const;
export type AuditEntityType = (typeof auditEntityTypes)[number];

/**
 * Every action the app records, in the order the Activity page's filter lists them. This is the
 * only list: the database checks the name's format, not its value, so adding an action here needs
 * no migration.
 */
export const auditActions = {
  "article.created": { entity: "article", label: "Article created" },
  "article.duplicated": { entity: "article", label: "Article duplicated" },
  "article.draft_saved": { entity: "article", label: "Draft saved" },
  "article.published": { entity: "article", label: "Article published" },
  "article.unpublished": { entity: "article", label: "Article unpublished" },
  "article.draft_discarded": { entity: "article", label: "Working draft discarded" },
  "article.revision_restored": { entity: "article", label: "Revision restored" },
  "article.slug_changed": { entity: "article", label: "Article URL changed" },
  "article.topics_changed": { entity: "article", label: "Article topics changed" },
  "article.review_settings_changed": { entity: "article", label: "Review owner or date changed" },
  "article.reviewed": { entity: "article", label: "Article marked reviewed" },
  "article.review_requested": { entity: "article", label: "Submitted for review" },
  "article.review_withdrawn": { entity: "article", label: "Review submission withdrawn" },
  "article.review_returned": { entity: "article", label: "Returned with a note" },
  "article.trashed": { entity: "article", label: "Article moved to the trash" },
  "article.restored": { entity: "article", label: "Article restored from the trash" },
  "article.purged": { entity: "article", label: "Article deleted permanently" },
  "topic.created": { entity: "topic", label: "Topic created" },
  "topic.updated": { entity: "topic", label: "Topic changed" },
  "topic.deleted": { entity: "topic", label: "Topic deleted" },
  "alert.created": { entity: "alert", label: "Service alert posted" },
  "alert.updated": { entity: "alert", label: "Service alert changed" },
  "alert.ended": { entity: "alert", label: "Service alert ended" },
  "alert.deleted": { entity: "alert", label: "Service alert deleted" },
  "synonym.created": { entity: "synonym", label: "Search synonyms added" },
  "synonym.updated": { entity: "synonym", label: "Search synonyms changed" },
  "synonym.deleted": { entity: "synonym", label: "Search synonyms deleted" },
  "getting_started.created": { entity: "getting_started", label: "Getting started group created" },
  "getting_started.updated": { entity: "getting_started", label: "Getting started group changed" },
  "getting_started.moved": { entity: "getting_started", label: "Getting started group moved" },
  "getting_started.deleted": { entity: "getting_started", label: "Getting started group deleted" },
  "content.imported": { entity: "content", label: "Content imported" },
  "content.exported": { entity: "content", label: "Content exported" },
  "image.uploaded": { entity: "image", label: "Image uploaded" },
  "image.cleanup": { entity: "image", label: "Unused images removed" },
  "account.created": { entity: "account", label: "Account created" },
  "account.role_changed": { entity: "account", label: "Account role changed" },
} as const satisfies Record<string, { entity: AuditEntityType; label: string }>;

export type AuditAction = keyof typeof auditActions;

export function isAuditAction(value: unknown): value is AuditAction {
  return typeof value === "string" && Object.hasOwn(auditActions, value);
}

type AuditValue = string | number | boolean | null | AuditValue[] | { [key: string]: AuditValue };
export type AuditDetails = { [key: string]: AuditValue };

// Sanitizing ----------------------------------------------------------------------------------------

// Keys that could hold secrets, personal data or whole article bodies. Their values are dropped,
// whatever a caller passes in.
const sensitiveKey =
  /token|secret|passw|cookie|session|e-?mail|authori[sz]|credential|nonce|verifier|^ip$|ip_?addr|forwarded|^address$|^body|body_?text|^html$|^content$|^message_?body$/i;
// Any run of address characters around an @, so names like o'brien, José or guest UPNs with #EXT#
// are caught whole.
const emailPattern = /[^\s@<>()[\]",;:'][^\s@<>()[\]",;:]*@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu;
const jwtPattern = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g;
const bearerPattern = /\bBearer\s+[^\s"',;]+/gi;
const maxDepth = 4;
const maxArrayItems = 50;
// Long enough for a topic description (500 characters), so a deleted topic's snapshot is whole.
const maxStringLength = 500;
// Text under these keys, and in anything inside them such as a change's from and to, may be longer,
// so a deleted getting started group's intro and link are kept whole too.
const longStringKeys = new Map([
  ["intro", GETTING_STARTED_INTRO_MAX],
  ["externalUrl", GETTING_STARTED_URL_MAX],
]);
/** Serialized details past this many bytes are replaced with a note, so an event always fits. */
export const AUDIT_DETAILS_MAX_BYTES = 16_384;

/** Masks email addresses and tokens in free text and caps its length. */
export function scrubAuditText(text: string, maxLength = maxStringLength): string {
  const scrubbed = text
    .replace(jwtPattern, "[token]")
    .replace(bearerPattern, "Bearer [redacted]")
    .replace(emailPattern, "[email]");
  return scrubbed.length > maxLength ? `${scrubbed.slice(0, maxLength - 1)}…` : scrubbed;
}

function cleanValue(value: unknown, depth: number, maxLength: number): AuditValue | undefined {
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "string") return scrubAuditText(value, maxLength);
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (typeof value !== "object" || depth >= maxDepth) return undefined;
  if (Array.isArray(value)) {
    return value.slice(0, maxArrayItems).map((item) => cleanValue(item, depth + 1, maxLength) ?? null);
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return undefined;
  return cleanObject(value as Record<string, unknown>, depth + 1, maxLength);
}

function cleanObject(value: Record<string, unknown>, depth: number, maxLength = maxStringLength): AuditDetails {
  const result: AuditDetails = {};
  for (const [key, entry] of Object.entries(value)) {
    if (sensitiveKey.test(key)) continue;
    const cleaned = cleanValue(entry, depth, longStringKeys.get(key) ?? maxLength);
    if (cleaned !== undefined) result[key] = cleaned;
  }
  return result;
}

/**
 * The details to store with an event: plain JSON only, with no keys that could hold secrets,
 * tokens, email addresses, IP addresses or article bodies, email addresses and tokens masked in
 * text, strings and lists capped, and the whole bounded by AUDIT_DETAILS_MAX_BYTES.
 */
export function sanitizeAuditDetails(details: unknown): AuditDetails {
  if (typeof details !== "object" || details === null || Array.isArray(details)) return {};
  const cleaned = cleanObject(details as Record<string, unknown>, 0);
  if (new TextEncoder().encode(JSON.stringify(cleaned)).length > AUDIT_DETAILS_MAX_BYTES) {
    return { omitted: "The details were too large to keep." };
  }
  return cleaned;
}

// Merging draft saves --------------------------------------------------------------------------------

export type LatestAuditEvent = {
  action: string;
  actorId: string | null;
  /** The event's first save. */
  occurredAt: Date;
  /** The event's last save: occurredAt, unless saves were merged into it. */
  lastOccurredAt: Date;
  /** Whether an import that changed the article, or didn't list all it changed, came after the last save. */
  importedSince: boolean;
};

/**
 * Whether a draft save by `actorId` updates `latest`, the article's most recent event, instead of
 * adding a row: `latest` is a draft save by the same person whose last save was at most
 * AUDIT_DRAFT_MERGE_MINUTES before `now` and whose first save was at most
 * AUDIT_DRAFT_MERGE_SPAN_MINUTES before it. Because `latest` is the article's newest event, a publish,
 * someone else's save or any other change in between stops the merge. An import is recorded as a
 * content event, not an article event, so `importedSince` stops it too.
 */
export function canMergeDraftSave(latest: LatestAuditEvent | undefined, actorId: string | null, now: Date) {
  if (!latest || actorId === null || latest.importedSince) return false;
  const sinceLast = now.getTime() - latest.lastOccurredAt.getTime();
  const sinceFirst = now.getTime() - latest.occurredAt.getTime();
  return latest.action === "article.draft_saved" && latest.actorId === actorId
    && sinceLast <= AUDIT_DRAFT_MERGE_MINUTES * 60_000 && sinceFirst <= AUDIT_DRAFT_MERGE_SPAN_MINUTES * 60_000;
}

type Change = { from: AuditValue; to: AuditValue };

function isChange(value: AuditValue | undefined): value is Change {
  return typeof value === "object" && value !== null && !Array.isArray(value) && "from" in value && "to" in value;
}

function stringList(value: AuditValue | undefined) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

// Topic names ---------------------------------------------------------------------------------------

/**
 * Events name topics by slug. New events store a topic as { slug, title }, with its title when the
 * event was recorded; older ones store the slug alone, and the Activity page looks up its current
 * title, showing the slug if the topic no longer exists. This covers the topic lists of a topics
 * change, a topic's parent topic, and an export's topic.
 */
function titledTopic(value: AuditValue | undefined): value is { slug: string; title?: AuditValue } {
  return typeof value === "object" && value !== null && !Array.isArray(value) && typeof value.slug === "string";
}

/** The slug of a topic stored either way, so a renamed topic still compares equal. */
function topicSlug(value: AuditValue): AuditValue {
  return titledTopic(value) ? value.slug : value;
}

function topicName(value: AuditValue | undefined) {
  if (titledTopic(value)) return typeof value.title === "string" && value.title ? value.title : value.slug;
  return typeof value === "string" ? value : "";
}

/** Topic slugs in `details` stored without a title. */
export function untitledAuditTopics(details: AuditDetails): string[] {
  const slugs = new Set<string>();
  const add = (value: AuditValue | undefined) => {
    if (typeof value === "string" && value) slugs.add(value);
  };
  const topics = details.topics;
  if (isChange(topics)) {
    for (const side of [topics.from, topics.to]) if (Array.isArray(side)) side.forEach(add);
  }
  const parent = details.parentSlug;
  if (isChange(parent)) {
    add(parent.from);
    add(parent.to);
  }
  add(details.topic);
  return [...slugs];
}

/** `details` with each topic slug stored without a title given its title from `titles`, if it has one. */
export function withAuditTopicTitles(details: AuditDetails, titles: ReadonlyMap<string, string>): AuditDetails {
  const titled = (value: AuditValue): AuditValue => {
    const title = typeof value === "string" ? titles.get(value) : undefined;
    return title === undefined ? value : { slug: value as string, title };
  };
  const result = { ...details };
  const topics = details.topics;
  if (isChange(topics)) {
    result.topics = {
      from: Array.isArray(topics.from) ? topics.from.map(titled) : topics.from,
      to: Array.isArray(topics.to) ? topics.to.map(titled) : topics.to,
    };
  }
  const parent = details.parentSlug;
  if (isChange(parent)) result.parentSlug = { from: titled(parent.from), to: titled(parent.to) };
  if (typeof details.topic === "string") result.topic = titled(details.topic);
  return result;
}

/** A change's value with topics reduced to their slugs, to tell whether it changed at all. */
function comparable(key: string, value: AuditValue) {
  if (key === "topics" && Array.isArray(value)) return JSON.stringify(value.map(topicSlug));
  if (key === "parentSlug") return JSON.stringify(topicSlug(value));
  return JSON.stringify(value);
}

/**
 * The details of a merged draft save: every field either save changed, each changed field going
 * from its value before the first save to its value after the latest, and the latest revision.
 * A field changed and then changed back is left out.
 */
export function mergeDraftSaveDetails(previous: AuditDetails, next: AuditDetails): AuditDetails {
  const merged: AuditDetails = { ...previous, ...next };
  const changed = [...new Set([...stringList(previous.changed), ...stringList(next.changed)])];
  for (const key of new Set([...Object.keys(previous), ...Object.keys(next)])) {
    const before = previous[key];
    const after = next[key];
    if (!isChange(before) && !isChange(after)) continue;
    const from = isChange(before) ? before.from : (after as Change).from;
    const to = isChange(after) ? after.to : (before as Change).to;
    if (comparable(key, from) === comparable(key, to)) {
      delete merged[key];
      const index = changed.indexOf(key);
      if (index >= 0) changed.splice(index, 1);
    } else {
      merged[key] = { from, to };
    }
  }
  merged.changed = changed;
  return merged;
}

// Descriptions -----------------------------------------------------------------------------------

export type DescribableAuditEvent = {
  action: string;
  entityLabel: string | null;
  entityId: string | null;
  details: AuditDetails;
  repeatCount: number;
};

const fieldNames: Record<string, string> = {
  title: "title",
  slug: "URL slug",
  summary: "summary",
  content: "content",
  topics: "topics",
  description: "description",
  sortOrder: "sort order",
  parentSlug: "parent topic",
  icon: "icon",
  severity: "severity",
  message: "message",
  link: "link",
  startsAt: "start",
  endsAt: "end",
  owner: "review owner",
  reviewDueOn: "review date",
  keywords: "search keywords",
  relatedGuides: "related guides",
  audience: "audience",
  terms: "terms",
  intro: "intro",
  kind: "type",
  externalUrl: "link",
  guides: "guides",
  published: "visibility",
};

function quoted(value: AuditValue | undefined) {
  return typeof value === "string" && value ? `“${value}”` : "";
}

function plural(count: number, one: string, many = `${one}s`) {
  return `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
}

function formatValue(key: string, value: AuditValue | undefined): string {
  if (value === null || value === undefined || value === "") {
    if (key === "owner") return "nobody";
    if (key === "parentSlug") return "top level";
    return "none";
  }
  if (Array.isArray(value)) return value.length ? value.map((item) => formatValue(key, item)).join(", ") : "none";
  if (titledTopic(value)) return topicName(value);
  if (typeof value === "string") {
    if (key === "reviewDueOn" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return shortDate.format(new Date(value));
    if ((key === "startsAt" || key === "endsAt") && !Number.isNaN(Date.parse(value))) return formatSiteTime(new Date(value));
    if (key === "severity" && isAlertSeverity(value)) return severityLabel(value);
    if (key === "role") return roleLabel(value);
    if (key === "kind") return value === "link" ? "link to another site" : value === "page" ? "page on this site" : value;
    if (key === "audience" && isArticleAudience(value)) return audienceName(value);
    return value;
  }
  if (key === "published" && typeof value === "boolean") return value ? "published" : "not published";
  return String(value);
}

/** "title from “a” to “b”, content" for the fields in details.changed. */
function describeChanges(details: AuditDetails) {
  const parts = stringList(details.changed).map((key) => {
    const name = fieldNames[key] ?? key;
    const change = details[key];
    if (!isChange(change)) return name;
    const quote = key === "title" ? (value: string) => `“${value}”` : (value: string) => value;
    return `${name} from ${quote(formatValue(key, change.from))} to ${quote(formatValue(key, change.to))}`;
  });
  return parts.join("; ");
}

function count(value: AuditValue | undefined) {
  return typeof value === "number" ? value : 0;
}

function importSummary(details: AuditDetails) {
  const parts: string[] = [];
  for (const [key, one] of [
    ["articles", "article"], ["topics", "topic"], ["redirects", "redirect"],
    ["synonymGroups", "synonym group"], ["gettingStartedGroups", "getting started group"],
  ] as const) {
    const counts = details[key];
    if (typeof counts !== "object" || counts === null || Array.isArray(counts)) continue;
    const created = count(counts.created);
    const updated = count(counts.updated);
    if (created) parts.push(`${plural(created, one)} created`);
    if (updated) parts.push(`${plural(updated, one)} updated`);
  }
  const images = details.images;
  if (typeof images === "object" && images !== null && !Array.isArray(images) && count(images.created)) {
    parts.push(`${plural(count(images.created), "image")} added`);
  }
  return parts.length ? parts.join(", ") : "nothing changed";
}

function imageType(value: AuditValue | undefined) {
  return typeof value === "string" && value.startsWith("image/") ? value.slice(6).toUpperCase() : "an";
}

function size(bytes: AuditValue | undefined) {
  if (typeof bytes !== "number") return "";
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Pixel size and the upload's own size, which uploads from 0.7.0 record. */
function uploadDetail(details: AuditDetails) {
  const { width, height, originalBytes } = details;
  const parts = [
    typeof width === "number" && typeof height === "number" ? `${width.toLocaleString("en-US")} × ${height.toLocaleString("en-US")} pixels` : null,
    size(originalBytes) ? `uploaded as ${size(originalBytes)}` : null,
  ].filter(Boolean);
  return parts.length ? `${parts.join(", ")}.`.replace(/^./, (first) => first.toUpperCase()) : null;
}

/**
 * What a deleted getting started group had, so an administrator can make it again by hand: its type,
 * URL slug, link or guides (by URL slug, which the guide picker also searches) and, last, its intro,
 * which keeps its line breaks. Email addresses in the intro were masked when it was recorded.
 */
function deletedGroupDetail(details: AuditDetails) {
  const state = details.published === true ? "a published" : details.published === false ? "an unpublished" : "a";
  const parts: string[] = [];
  if (details.kind === "link") {
    const url = typeof details.externalUrl === "string" && details.externalUrl ? `, ${details.externalUrl}` : "";
    parts.push(`It was ${state} link to another site${url}.`);
  } else if (details.kind === "page") {
    parts.push(`It was ${state} page on this site.`);
  }
  if (typeof details.slug === "string" && details.slug) parts.push(`URL slug: ${details.slug}.`);
  if (details.kind === "page") {
    const guides = stringList(details.guides);
    parts.push(guides.length ? `Guides, in order, by URL slug: ${guides.join(", ")}.` : "It listed no guides.");
  }
  const sentences = parts.join(" ");
  const intro = typeof details.intro === "string" && details.intro ? `Intro:\n${details.intro}` : "";
  return [sentences, intro].filter(Boolean).join("\n") || null;
}

/**
 * What an event says on the Activity page: a plain-English summary, such as Published “VPN setup”,
 * and an optional detail line, such as which fields changed. Unknown actions, for example from a
 * newer version of the app, show their name.
 */
export function describeAuditEvent(event: DescribableAuditEvent): { summary: string; detail: string | null } {
  const { details, repeatCount } = event;
  const label = quoted(event.entityLabel ?? undefined);
  const name = label || "an item";
  const changes = describeChanges(details);
  const withChanges = (summary: string, detail = changes) => ({ summary, detail: detail ? `Changed ${detail}.` : null });

  switch (event.action) {
    case "article.created":
      return {
        summary: details.published === true ? `Created and published ${name}` : `Created ${name} as a draft`,
        // Recorded only when it isn't for everyone, the default.
        detail: isArticleAudience(details.audience) ? `Audience: ${audienceName(details.audience)}.` : null,
      };
    case "article.duplicated": {
      // The copy is the event's article; the original is named in the details, with its title then.
      const from = quoted(details.sourceTitle) || quoted(details.sourceSlug) || "another article";
      const what = details.copied === "working-draft" || details.copied === "published" || details.copied === "draft"
        ? duplicateSourceLabel(details.copied) : "the article";
      const where = typeof details.sourceSlug === "string" && details.sourceSlug ? ` The original’s URL slug is ${details.sourceSlug}.` : "";
      return { summary: `Created ${name} as a draft copy of ${from}`, detail: `Copied ${what}.${where}` };
    }
    case "article.draft_saved": {
      const saves = repeatCount > 1 ? ` (${plural(repeatCount, "save")})` : "";
      const draft = details.workingDraft === true ? "a working draft of" : "draft";
      return withChanges(`Saved ${draft} ${name}${saves}`);
    }
    case "article.published": {
      // A publish that approved a student worker's submission names who submitted it.
      const approved = typeof details.submittedBy === "string" && details.submittedBy
        ? `, approving the changes ${details.submittedBy} submitted for review` : "";
      return withChanges(`${details.firstPublish === true ? `Published ${name} for the first time` : `Published ${name}`}${approved}`);
    }
    case "article.unpublished":
      return { summary: `Unpublished ${name}`, detail: null };
    case "article.draft_discarded":
      return { summary: `Discarded the working draft of ${name}`, detail: null };
    case "article.revision_restored": {
      const revision = typeof details.revisionId === "string" ? ` revision ${details.revisionId}` : " a revision";
      const target = details.workingDraft === true ? " as a working draft" : "";
      return withChanges(`Restored${revision} of ${name}${target}`);
    }
    case "article.slug_changed": {
      const change = details.slug;
      return isChange(change)
        ? { summary: `Changed the URL slug of ${name} from ${formatValue("slug", change.from)} to ${formatValue("slug", change.to)}`, detail: null }
        : { summary: `Changed the URL slug of ${name}`, detail: null };
    }
    case "article.topics_changed": {
      const change = details.topics;
      return isChange(change)
        ? { summary: `Changed the topics of ${name} from ${formatValue("topics", change.from)} to ${formatValue("topics", change.to)}`, detail: "The first topic is the primary topic." }
        : { summary: `Changed the topics of ${name}`, detail: null };
    }
    case "article.review_settings_changed":
      return { summary: `Changed the review settings of ${name}`, detail: changes ? `Changed ${changes}.` : null };
    case "article.reviewed": {
      const next = typeof details.reviewDueOn === "object" && isChange(details.reviewDueOn) ? details.reviewDueOn.to : details.reviewDueOn;
      return {
        summary: `Marked ${name} reviewed`,
        detail: typeof next === "string" && next ? `Next review ${formatValue("reviewDueOn", next)}.` : "No next review date.",
      };
    }
    case "article.review_requested": {
      const draft = details.workingDraft === true ? "the working draft of " : "";
      return {
        summary: `Submitted ${draft}${name} for review`,
        detail: details.resubmitted === true ? "Submitted again after changes were asked for." : null,
      };
    }
    case "article.review_withdrawn": {
      // An import that replaces the submitted changes ends the submission too.
      if (details.byImport === true) {
        const by = typeof details.submittedBy === "string" && details.submittedBy ? ` by ${details.submittedBy}` : "";
        return {
          summary: `Ended the review submission of ${name}${by}`,
          detail: "An import replaced the submitted changes.",
        };
      }
      return { summary: `Withdrew ${name} from review`, detail: null };
    }
    case "article.review_returned": {
      const to = typeof details.submittedBy === "string" && details.submittedBy ? ` to ${details.submittedBy}` : "";
      // The note itself is kept with the request, not in the log; only its length is recorded.
      const length = typeof details.noteLength === "number" ? ` (${plural(details.noteLength, "character")})` : "";
      return { summary: `Returned ${name}${to} with a note${length}`, detail: "Not published. The note is shown in the editor." };
    }
    case "article.trashed":
      return {
        summary: `Moved ${name} to the trash`,
        detail: details.wasPublished === true ? "It was published and is now unpublished." : "It was a draft.",
      };
    case "article.restored":
      return {
        summary: `Restored ${name} from the trash`,
        detail: details.wasPublished === true ? "It was published before; it comes back unpublished." : "It comes back as a draft.",
      };
    case "article.purged": {
      const by = typeof details.deletedBy === "string" && details.deletedBy ? ` by ${details.deletedBy}` : "";
      const when = typeof details.deletedAt === "string" && !Number.isNaN(Date.parse(details.deletedAt))
        ? ` on ${formatSiteTime(new Date(details.deletedAt))}` : "";
      return {
        summary: details.automatic === true ? `Deleted ${name} permanently after ${TRASH_RETENTION_DAYS} days in the trash` : `Deleted ${name} permanently`,
        detail: `Moved to the trash${by}${when}.${details.wasPublished === true ? " It had been published." : ""}`,
      };
    }
    case "topic.created":
      return { summary: `Created topic ${name}`, detail: null };
    case "topic.updated":
      return { summary: `Changed topic ${name}`, detail: changes ? `Changed ${changes}.` : "Saved with no changes." };
    case "topic.deleted":
      return { summary: `Deleted topic ${name}`, detail: null };
    case "alert.created": {
      const severity = isAlertSeverity(details.severity) ? `${severityLabel(details.severity).toLowerCase()} ` : "";
      return {
        summary: `Posted ${severity}alert ${name}`,
        detail: typeof details.startsAt === "string" && typeof details.endsAt === "string"
          ? `Showing ${formatValue("startsAt", details.startsAt)} to ${formatValue("endsAt", details.endsAt)}.`
          : null,
      };
    }
    case "alert.updated":
      return { summary: `Changed alert ${name}`, detail: changes ? `Changed ${changes}.` : "Saved with no changes." };
    case "alert.ended":
      return { summary: `Ended alert ${name}`, detail: null };
    case "alert.deleted":
      return { summary: `Deleted alert ${name}`, detail: null };
    case "synonym.created":
      return { summary: `Added search synonyms ${name}`, detail: "Searches with few results for one of these terms also find the others." };
    case "synonym.updated":
      return { summary: `Changed search synonyms ${name}`, detail: changes ? `Changed ${changes}.` : "Saved with no changes." };
    case "synonym.deleted":
      return { summary: `Deleted search synonyms ${name}`, detail: null };
    case "getting_started.created": {
      const what = details.kind === "link" ? "a link to another site" : "a page on this site";
      return {
        summary: `${details.published === true ? "Created and published" : "Created"} getting started group ${name}`,
        detail: `It is ${what}.`,
      };
    }
    case "getting_started.updated":
      return { summary: `Changed getting started group ${name}`, detail: changes ? `Changed ${changes}.` : "Saved with no changes." };
    case "getting_started.moved": {
      const change = details.position;
      const where = isChange(change) && typeof change.from === "number" && typeof change.to === "number"
        ? ` from position ${change.from} to ${change.to}` : "";
      return { summary: `Moved getting started group ${name}${where}`, detail: null };
    }
    case "getting_started.deleted":
      return { summary: `Deleted getting started group ${name}`, detail: deletedGroupDetail(details) };
    case "content.imported": {
      const mode = details.mode === "update" ? "updating existing content" : "skipping existing content";
      // Imports don't refuse published articles with template text, as the editor does, so the log says how many.
      const templateText = count(details.templateTextArticles)
        ? ` ${plural(count(details.templateTextArticles), "published article")} still had template text to replace.` : "";
      return { summary: `Imported content: ${importSummary(details)}`, detail: `Imported ${mode}.${templateText}` };
    }
    case "content.exported": {
      const what = details.scope === "topics" ? "topics only"
        : details.scope === "topic" ? `topic ${quoted(topicName(details.topic)) || "a topic"}` : "all content";
      const counts = [
        typeof details.articles === "number" ? plural(details.articles, "article") : null,
        typeof details.topics === "number" ? plural(details.topics, "topic") : null,
        typeof details.images === "number" ? plural(details.images, "image") : null,
        typeof details.synonymGroups === "number" ? plural(details.synonymGroups, "synonym group") : null,
        typeof details.gettingStartedGroups === "number" ? plural(details.gettingStartedGroups, "getting started group") : null,
      ].filter(Boolean);
      return { summary: `Exported ${what}`, detail: counts.length ? `${counts.join(", ")}.` : null };
    }
    case "image.uploaded":
      return { summary: `Uploaded ${imageType(details.contentType)} image${size(details.bytes) ? ` (${size(details.bytes)})` : ""}`, detail: uploadDetail(details) };
    case "image.cleanup":
      return { summary: `Removed ${plural(count(details.removed), "unused image")}`, detail: "Uploads no article, draft or revision used for 24 hours." };
    case "account.created":
      return { summary: `Account created for ${name} at first sign-in`, detail: null };
    case "account.role_changed": {
      const change = details.role;
      return {
        summary: isChange(change)
          ? `Role of ${name} changed from ${formatValue("role", change.from)} to ${formatValue("role", change.to)}`
          : `Role of ${name} changed`,
        detail: "Roles are assigned in Microsoft Entra and applied at sign-in.",
      };
    }
    default:
      return { summary: label ? `${event.action} ${label}` : event.action, detail: null };
  }
}

// Activity page filters -----------------------------------------------------------------------------

export type ActivityFilters = {
  actor: string | null;
  action: AuditAction | null;
  article: string | null;
  /** An article URL slug that was typed but isn't valid, so it can be shown back with a notice. */
  invalidArticle: string | null;
  topic: string | null;
  alert: string | null;
  from: string | null;
  to: string | null;
  page: number;
};

type SearchValue = string | string[] | undefined;

const uuidPattern = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const datePattern = /^(\d{4})-(\d{2})-(\d{2})$/;

function single(value: SearchValue) {
  const text = typeof value === "string" ? value.trim() : "";
  return text && text.isWellFormed() ? text : null;
}

/** A calendar date as YYYY-MM-DD, or null. */
function validActivityDate(value: string | null) {
  const match = value ? datePattern.exec(value) : null;
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return year >= 2000 && year <= 2999 && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? value : null;
}

/**
 * The Activity page's filters from its query string. Anything invalid is ignored, but an invalid
 * article URL slug is kept in invalidArticle so the page can say why it shows all activity.
 */
export function parseActivityFilters(query: Record<string, SearchValue>): ActivityFilters {
  const actor = single(query.actor);
  const action = single(query.action);
  const article = single(query.article);
  const typedArticle = typeof query.article === "string" ? query.article.trim().toWellFormed() : "";
  const topic = single(query.topic);
  const alert = single(query.alert);
  const page = Number(single(query.page) ?? "1");
  let from = validActivityDate(single(query.from));
  let to = validActivityDate(single(query.to));
  if (from && to && from > to) [from, to] = [to, from];
  return {
    actor: actor === "system" || (actor && uuidPattern.test(actor)) ? actor.toLowerCase() : null,
    action: isAuditAction(action) ? action : null,
    article: article && isArticleSlug(article) ? article : null,
    invalidArticle: typedArticle && !(article && isArticleSlug(article)) ? typedArticle.slice(0, 200).toWellFormed() : null,
    topic: topic && isArticleSlug(topic) ? topic : null,
    alert: alert && uuidPattern.test(alert) ? alert.toLowerCase() : null,
    from,
    to,
    page: Number.isInteger(page) && page >= 1 ? Math.min(page, AUDIT_MAX_PAGE) : 1,
  };
}

/** The query string for `filters`, leaving out empty filters and page 1. */
function activityQuery(filters: ActivityFilters) {
  const params = new URLSearchParams();
  for (const key of ["actor", "action", "article", "topic", "alert", "from", "to"] as const) {
    const value = filters[key];
    if (value) params.set(key, value);
  }
  if (filters.page > 1) params.set("page", String(filters.page));
  return params.toString();
}

export function activityHref(filters: ActivityFilters) {
  const query = activityQuery(filters);
  return query ? `/admin/activity?${query}` : "/admin/activity";
}
