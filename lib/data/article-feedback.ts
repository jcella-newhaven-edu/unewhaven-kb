import "server-only";
import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/admin/auth";
import { isArticleSlug } from "@/lib/admin/validation";
import { feedbackReasons, isFeedbackReason, type ArticleFeedbackInput, type FeedbackReason } from "@/lib/article-feedback";
import { clientHash } from "@/lib/client-hash";
import { queryRows } from "@/lib/postgres";

/** Days of counts kept, today included. Older rows are deleted when feedback is recorded or read. */
export const FEEDBACK_RETENTION_DAYS = 400;
/** Days the admin report covers, today included. */
export const FEEDBACK_REPORT_DAYS = 30;
/**
 * Client addresses counted per article per day. An address that answers first after this many is
 * dropped for the day; addresses already counted keep counting up to their own cap. So a flood
 * needs this many addresses to keep new readers out, and one day adds at most
 * FEEDBACK_DAILY_CLIENTS_PER_ARTICLE * FEEDBACK_PER_ADDRESS_PER_ARTICLE answers to an article.
 */
export const FEEDBACK_DAILY_CLIENTS_PER_ARTICLE = 200;
/**
 * Articles need this many reader-days to appear in the least helpful list. Reader-days are the
 * distinct client addresses that answered each day, summed over the report period, so this stops
 * one address from listing an article within a single day. It is not proof of separate people:
 * one address answering on this many days, an address counted again after a restart (see
 * `answered` below), or someone with many addresses, such as an IPv6 range, can still list an
 * article. Anonymous answers can't prevent that, so the list is a signal for editors to check.
 */
export const FEEDBACK_MIN_SAMPLE = 5;
/**
 * Answers counted per client address per article per day. Readers on campus can share one NAT
 * address, so this is only a coarse cap on one address flooding an article, and a busy NAT
 * address past it is undercounted without notice; each browser remembers on its own that it
 * already answered (see components/ArticleFeedback.tsx).
 */
export const FEEDBACK_PER_ADDRESS_PER_ARTICLE = 10;
/** Address and article pairs remembered for today. Past this, further answers today are dropped. */
const MAX_REMEMBERED_ANSWERS = 100_000;
const LEAST_HELPFUL_LIMIT = 10;

/** Deletes counts past FEEDBACK_RETENTION_DAYS before `day`, the statement parameter given. */
function retired(day: string) {
  return `DELETE FROM article_feedback_daily WHERE day < ${day} - ${FEEDBACK_RETENTION_DAYS - 1}`;
}

/**
 * Validates what the widget sent. Server actions accept any serializable value from any caller,
 * so this checks shape and types and returns null for anything else.
 */
export function parseArticleFeedback(input: unknown): Required<ArticleFeedbackInput> | null {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return null;
  const { slug, helpful, reason = null } = input as Record<string, unknown>;
  if (typeof slug !== "string" || !isArticleSlug(slug) || typeof helpful !== "boolean") return null;
  if (reason !== null && (helpful || !isFeedbackReason(reason))) return null;
  return { slug, helpful, reason };
}

// How many answers each client address sent for each article today, keyed by keyed hash (see
// lib/client-hash.ts). Kept only in this process: the database only counts how many addresses
// answered, and never holds anything that could tell answers apart. A restart forgets it, which at
// most lets an address send more that day and be counted as one more reader.
const answered = { day: "", counts: new Map<string, number>() };
// The count of an address whose answers were used up by exhaust(). Past every cap, and release()
// never lowers it.
const EXHAUSTED = Number.POSITIVE_INFINITY;

/**
 * The UTC day of `now`, as YYYY-MM-DD. The app decides the day and passes it to the database, so
 * the in-memory caps and the stored counts never disagree about which day an answer belongs to.
 */
function utcDay(now: Date) {
  return now.toISOString().slice(0, 10);
}

type Claim =
  | {
    status: "claimed";
    /** The address's first answer for the article today, which makes it one more reader. */
    first: boolean;
    /** Gives the answer back, when nothing was counted. */
    release: () => void;
    /** Uses up the address's answers for the article today, when the article refused it as a reader. */
    exhaust: () => void;
  }
  | { status: "limited" };

/**
 * Reserves one of this address's answers for the article today, or "limited" past
 * FEEDBACK_PER_ADDRESS_PER_ARTICLE or the memory bound. Synchronous, so concurrent requests can't
 * pass the cap together.
 */
export function claimFeedbackSlot(slug: string, forwardedFor: string | null, now = new Date()): Claim {
  const day = utcDay(now);
  if (answered.day !== day) {
    answered.day = day;
    answered.counts = new Map();
  }
  // 16 bytes of the hash keep collisions negligible at this size and the map small.
  const key = clientHash(forwardedFor, `article-feedback:${slug}`).subarray(0, 16).toString("base64url");
  const count = answered.counts.get(key) ?? 0;
  if (count >= FEEDBACK_PER_ADDRESS_PER_ARTICLE) return { status: "limited" };
  if (count === 0 && answered.counts.size >= MAX_REMEMBERED_ANSWERS) return { status: "limited" };
  const counts = answered.counts;
  counts.set(key, count + 1);
  let settled = false;
  return {
    status: "claimed",
    first: count === 0,
    release: () => {
      if (settled) return;
      settled = true;
      const current = counts.get(key) ?? 0;
      // Another answer from this address used up its answers for the day (exhaust()) while this
      // one was in flight: giving one back would let the address answer again.
      if (current === EXHAUSTED) return;
      if (current <= 1) counts.delete(key);
      else counts.set(key, current - 1);
    },
    exhaust: () => {
      if (settled) return;
      settled = true;
      counts.set(key, EXHAUSTED);
    },
  };
}

/** Forgets today's answers. For tests. */
export function resetFeedbackSlots() {
  answered.day = "";
  answered.counts = new Map();
}

/**
 * - "recorded": counted.
 * - "limited": dropped by a daily cap (readers per article, answers per address) or the in-memory
 *   limit.
 * - "not-found": no published article has this slug.
 */
export type FeedbackOutcome = "recorded" | "limited" | "not-found";

export async function recordArticleFeedback(
  { slug, helpful, reason }: Required<ArticleFeedbackInput>,
  forwardedFor: string | null,
  now = new Date(),
): Promise<FeedbackOutcome> {
  const claim = claimFeedbackSlot(slug, forwardedFor, now);
  if (claim.status !== "claimed") return "limited";

  const counts = [
    helpful ? 1 : 0,
    helpful ? 0 : 1,
    ...feedbackReasons.map(({ id }) => (reason === id ? 1 : 0)),
    claim.first ? 1 : 0,
  ];
  const columns = ["helpful", "not_helpful", ...feedbackReasons.map(({ id }) => id), "distinct_clients"];
  const capParam = `$${columns.length + 2}`;
  // The day the in-memory claim was made for, not the database's own clock.
  const dayParam = `$${columns.length + 3}::date`;
  let row: { found: boolean; counted: boolean } | undefined;
  try {
    // One statement: only a published article counts, and a new reader counts only while the day
    // has fewer than FEEDBACK_DAILY_CLIENTS_PER_ARTICLE. An address already counted today keeps
    // counting up to its own cap. Concurrent answers can pass the cap by a few, which doesn't
    // matter for a bound on abuse.
    [row] = await queryRows<{ found: boolean; counted: boolean }>(
      `WITH retired AS (${retired(dayParam)}),
       target AS (SELECT slug FROM articles WHERE slug = $1 AND published),
       counted AS (
         INSERT INTO article_feedback_daily AS f (article_slug, day, ${columns.join(", ")})
         SELECT slug, ${dayParam}, ${columns.map((_, index) => `$${index + 2}::integer`).join(", ")} FROM target
         ON CONFLICT (article_slug, day) DO UPDATE
         SET ${columns.map((column) => `${column} = f.${column} + EXCLUDED.${column}`).join(", ")}
         WHERE EXCLUDED.distinct_clients = 0 OR f.distinct_clients < ${capParam}
         RETURNING 1
       )
       SELECT EXISTS (SELECT 1 FROM target) AS found, EXISTS (SELECT 1 FROM counted) AS counted`,
      [slug, ...counts, FEEDBACK_DAILY_CLIENTS_PER_ARTICLE, utcDay(now)],
    );
  } catch (error) {
    // Nothing was counted, so give the address its answer back.
    claim.release();
    throw error;
  }
  if (!row?.found) {
    claim.release();
    return "not-found";
  }
  if (row.counted) return "recorded";
  // The article already has its readers for today. Later answers from this address would no
  // longer be its first, so they would skip that check: refuse them here instead.
  claim.exhaust();
  return "limited";
}

export type ArticleFeedbackSummary = {
  slug: string;
  title: string;
  published: boolean;
  helpful: number;
  notHelpful: number;
  total: number;
  /**
   * Reader-days: the distinct client addresses that answered each day, summed over the period. One
   * address answering on several days counts once for each day.
   */
  readers: number;
  /** Rounded to a whole percent. */
  helpfulPercent: number;
  reasons: Record<FeedbackReason, number>;
};

type FeedbackRow = Omit<ArticleFeedbackSummary, "total" | "helpfulPercent" | "reasons"> & Record<FeedbackReason, number>;

/**
 * Orders articles by answers, then picks the least helpful of those with at least
 * FEEDBACK_MIN_SAMPLE reader-days, so answers from one address on one day can't put an article
 * there.
 */
export function summarizeArticleFeedback(rows: FeedbackRow[]) {
  const articles = rows.map((row): ArticleFeedbackSummary => {
    const total = row.helpful + row.notHelpful;
    return {
      slug: row.slug,
      title: row.title,
      published: row.published,
      helpful: row.helpful,
      notHelpful: row.notHelpful,
      total,
      readers: row.readers,
      helpfulPercent: total ? Math.round((row.helpful / total) * 100) : 0,
      reasons: Object.fromEntries(feedbackReasons.map(({ id }) => [id, row[id]])) as Record<FeedbackReason, number>,
    };
  }).sort((left, right) => right.total - left.total || left.title.localeCompare(right.title));

  const leastHelpful = articles
    .filter(({ readers, notHelpful }) => readers >= FEEDBACK_MIN_SAMPLE && notHelpful > 0)
    // Exact ratios, so rounding never ties two different scores.
    .sort((left, right) => left.helpful / left.total - right.helpful / right.total
      || right.notHelpful - left.notHelpful || left.title.localeCompare(right.title))
    .slice(0, LEAST_HELPFUL_LIMIT);

  return { articles, leastHelpful };
}

/** The last 30 days of answers for the admin dashboard. Editors and administrators. */
export async function listArticleFeedback() {
  const session = await getAdminSession();
  if (session?.role !== "admin" && session?.role !== "editor") redirect("/admin");

  const day = utcDay(new Date());
  await queryRows(retired("$1::date"), [day]);
  const rows = await queryRows<FeedbackRow>(
    `SELECT f.article_slug AS slug, a.title, a.published,
            sum(f.helpful)::integer AS helpful, sum(f.not_helpful)::integer AS "notHelpful",
            sum(f.distinct_clients)::integer AS readers,
            ${feedbackReasons.map(({ id }) => `sum(f.${id})::integer AS ${id}`).join(", ")}
     FROM article_feedback_daily f JOIN articles a ON a.slug = f.article_slug AND a.deleted_at IS NULL
     WHERE f.day >= $1::date - ${FEEDBACK_REPORT_DAYS - 1}
     GROUP BY f.article_slug, a.title, a.published`,
    [day],
  );
  return summarizeArticleFeedback(rows);
}
