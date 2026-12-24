import "server-only";
import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/admin/auth";
import { isArticleSlug } from "@/lib/admin/validation";
import { feedbackReasons, isFeedbackReason, type ArticleFeedbackInput, type FeedbackReason } from "@/lib/article-feedback";
import { clientHash } from "@/lib/client-hash";
import { queryRows } from "@/lib/postgres";

const today = "(statement_timestamp() AT TIME ZONE 'UTC')::date";

/** Days of counts kept, today included. Older rows are deleted when feedback is recorded or read. */
export const FEEDBACK_RETENTION_DAYS = 400;
/** Days the admin report covers, today included. */
export const FEEDBACK_REPORT_DAYS = 30;
/** Answers counted per article per day, whoever sends them, so a flood can't skew an article for long. */
export const FEEDBACK_DAILY_CAP_PER_ARTICLE = 500;
/** Articles need this many answers in the report period to appear in the least helpful list. */
export const FEEDBACK_MIN_SAMPLE = 5;
/**
 * Answers counted per client address per article per day. Readers on campus can share one NAT
 * address, so this is only a coarse cap on one address flooding an article; each browser
 * remembers on its own that it already answered (see components/ArticleFeedback.tsx).
 */
export const FEEDBACK_PER_ADDRESS_PER_ARTICLE = 20;
/** Address and article pairs remembered for today. Past this, further answers today are dropped. */
const MAX_REMEMBERED_ANSWERS = 100_000;
const LEAST_HELPFUL_LIMIT = 10;

const retired = `DELETE FROM article_feedback_daily WHERE day < ${today} - ${FEEDBACK_RETENTION_DAYS - 1}`;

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
// lib/client-hash.ts). Kept only in this process: the database never holds anything that could
// tell answers apart. A restart forgets it, which at most lets an address send more that day.
const answered = { day: "", counts: new Map<string, number>() };

function utcDay(now: Date) {
  return now.toISOString().slice(0, 10);
}

type Claim = { status: "claimed"; release: () => void } | { status: "limited" };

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
  let released = false;
  return {
    status: "claimed",
    release: () => {
      if (released) return;
      released = true;
      const current = counts.get(key) ?? 0;
      if (current <= 1) counts.delete(key);
      else counts.set(key, current - 1);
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
 * - "limited": dropped by a daily cap (per article, per address) or the in-memory limit.
 * - "not-found": no published article has this slug.
 */
export type FeedbackOutcome = "recorded" | "limited" | "not-found";

export async function recordArticleFeedback(
  { slug, helpful, reason }: Required<ArticleFeedbackInput>,
  forwardedFor: string | null,
): Promise<FeedbackOutcome> {
  const claim = claimFeedbackSlot(slug, forwardedFor);
  if (claim.status !== "claimed") return "limited";

  const counts = [helpful ? 1 : 0, helpful ? 0 : 1, ...feedbackReasons.map(({ id }) => (reason === id ? 1 : 0))];
  const columns = ["helpful", "not_helpful", ...feedbackReasons.map(({ id }) => id)];
  let row: { found: boolean; counted: boolean } | undefined;
  try {
    // One statement: only a published article counts, and a day stops counting at the cap.
    // Concurrent answers can pass the cap by a few, which doesn't matter for a bound on abuse.
    [row] = await queryRows<{ found: boolean; counted: boolean }>(
      `WITH retired AS (${retired}),
       target AS (SELECT slug FROM articles WHERE slug = $1 AND published),
       counted AS (
         INSERT INTO article_feedback_daily AS f (article_slug, day, ${columns.join(", ")})
         SELECT slug, ${today}, ${columns.map((_, index) => `$${index + 2}::integer`).join(", ")} FROM target
         ON CONFLICT (article_slug, day) DO UPDATE
         SET ${columns.map((column) => `${column} = f.${column} + EXCLUDED.${column}`).join(", ")}
         WHERE f.helpful + f.not_helpful < $${columns.length + 2}
         RETURNING 1
       )
       SELECT EXISTS (SELECT 1 FROM target) AS found, EXISTS (SELECT 1 FROM counted) AS counted`,
      [slug, ...counts, FEEDBACK_DAILY_CAP_PER_ARTICLE],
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
  return row.counted ? "recorded" : "limited";
}

export type ArticleFeedbackSummary = {
  slug: string;
  title: string;
  published: boolean;
  helpful: number;
  notHelpful: number;
  total: number;
  /** Rounded to a whole percent. */
  helpfulPercent: number;
  reasons: Record<FeedbackReason, number>;
};

type FeedbackRow = Omit<ArticleFeedbackSummary, "total" | "helpfulPercent" | "reasons"> & Record<FeedbackReason, number>;

/** Orders articles by answers, then picks the least helpful of those with enough answers. */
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
      helpfulPercent: total ? Math.round((row.helpful / total) * 100) : 0,
      reasons: Object.fromEntries(feedbackReasons.map(({ id }) => [id, row[id]])) as Record<FeedbackReason, number>,
    };
  }).sort((left, right) => right.total - left.total || left.title.localeCompare(right.title));

  const leastHelpful = articles
    .filter(({ total, notHelpful }) => total >= FEEDBACK_MIN_SAMPLE && notHelpful > 0)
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

  await queryRows(retired);
  const rows = await queryRows<FeedbackRow>(
    `SELECT f.article_slug AS slug, a.title, a.published,
            sum(f.helpful)::integer AS helpful, sum(f.not_helpful)::integer AS "notHelpful",
            ${feedbackReasons.map(({ id }) => `sum(f.${id})::integer AS ${id}`).join(", ")}
     FROM article_feedback_daily f JOIN articles a ON a.slug = f.article_slug
     WHERE f.day >= ${today} - ${FEEDBACK_REPORT_DAYS - 1}
     GROUP BY f.article_slug, a.title, a.published`,
  );
  return summarizeArticleFeedback(rows);
}
