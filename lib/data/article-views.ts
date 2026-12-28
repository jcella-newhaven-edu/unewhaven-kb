import "server-only";
import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/admin/auth";
import { isArticleSlug } from "@/lib/admin/validation";
import { createDailyClientCaps } from "@/lib/daily-client-caps";
import { siteDay } from "@/lib/date-format";
import { queryRows } from "@/lib/postgres";

// Anonymous article view counts. The article page sends one request per page load from the
// browser (components/ArticleViewBeacon.tsx), so cached pages stay cached and a view is only
// counted once the page was actually shown. The database holds one count per article per
// Connecticut day and nothing about who viewed it; the per-address caps below live in memory only.

/** Days of counts kept, today included. Older rows are deleted as views are recorded and read. */
export const VIEW_RETENTION_DAYS = 400;
/** Days the dashboard's Views column covers, today included. */
export const VIEW_REPORT_DAYS = 30;
/** Days of the shorter trend shown under each count, today included. */
export const VIEW_TREND_DAYS = 7;
/**
 * Views counted per client address per article per day. Readers on campus share a few NAT
 * addresses, so this is set well above what one person does and only bounds one address inflating
 * an article; a busy shared address past it is undercounted without notice.
 */
export const VIEWS_PER_ADDRESS_PER_ARTICLE = 100;
/** Views counted per client address per day across all articles, so one address can't inflate every article. */
export const VIEWS_PER_ADDRESS_PER_DAY = 1000;
/** Address and article pairs (and addresses) remembered for today. Past this, new ones are dropped for the day. */
const MAX_REMEMBERED_VIEWS = 100_000;

const perArticle = createDailyClientCaps({ purpose: "article-views", perScope: VIEWS_PER_ADDRESS_PER_ARTICLE, maxKeys: MAX_REMEMBERED_VIEWS });
const perAddress = createDailyClientCaps({ purpose: "article-views-total", perScope: VIEWS_PER_ADDRESS_PER_DAY, maxKeys: MAX_REMEMBERED_VIEWS });

/** Forgets today's caps and when old counts were last deleted. For tests. */
export function resetArticleViewCaps() {
  perArticle.reset();
  perAddress.reset();
  prunedDay = "";
}

/** Deletes counts past VIEW_RETENTION_DAYS before `day`, the statement parameter given. */
function retired(day: string) {
  return `DELETE FROM article_view_daily WHERE day < ${day} - ${VIEW_RETENTION_DAYS - 1}`;
}

// The Connecticut day this process last deleted old counts while recording. Views arrive far more
// often than feedback, so recording deletes them with the first view each day rather than with
// every view; the dashboard also deletes them whenever it reads the counts.
let prunedDay = "";

/** The slug of a view request's body, `{"slug":"..."}`, or null for anything else. */
export function parseArticleView(text: string): string | null {
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof input !== "object" || input === null || Array.isArray(input)) return null;
  const { slug } = input as Record<string, unknown>;
  return typeof slug === "string" && isArticleSlug(slug) ? slug : null;
}

// Crawlers, link previewers, monitors and scripted clients, by user agent. Most never run the
// page's script, so they never send a view anyway; this catches the ones that do. The user agent
// is only read here, at request time, and never stored.
const botAgent = /bot\b|bot\/|crawl|spider|slurp|scrap|preview|fetcher|monitor|uptime|headless|lighthouse|pagespeed|phantom|puppeteer|playwright|selenium|facebookexternalhit|embedly|whatsapp|skypeuripreview|curl\/|wget\/|python|httpclient|http-client|go-http|okhttp|java\/|axios|node-fetch|undici|libwww|postman/i;

/** Whether a user agent looks like a bot or script rather than a reader's browser. An empty one counts as a bot. */
export function isLikelyBot(userAgent: string | null) {
  return !userAgent?.trim() || botAgent.test(userAgent);
}

/**
 * - "recorded": counted.
 * - "limited": dropped by a per-address cap or the in-memory limit.
 * - "not-found": no published article has this slug.
 */
export type ViewOutcome = "recorded" | "limited" | "not-found";

/** Adds one view of a published article to today's count, within the per-address caps. */
export async function recordArticleView(slug: string, forwardedFor: string | null, now = new Date()): Promise<ViewOutcome> {
  // The app decides the day, so the in-memory caps and the stored counts always agree on it.
  const day = siteDay(now);
  const article = perArticle.claim(slug, forwardedFor, day);
  if (article.status !== "claimed") return "limited";
  const address = perAddress.claim("", forwardedFor, day);
  if (address.status !== "claimed") {
    article.release();
    return "limited";
  }
  const release = () => {
    article.release();
    address.release();
  };

  const prune = prunedDay !== day;
  let rows: unknown[];
  try {
    // One statement: only a published article counts. Trashed articles are never published.
    rows = await queryRows(
      `${prune ? `WITH retired AS (${retired("$2::date")}) ` : ""}
       INSERT INTO article_view_daily AS v (article_slug, day, views)
       SELECT slug, $2::date, 1 FROM articles WHERE slug = $1 AND published
       ON CONFLICT (article_slug, day) DO UPDATE SET views = v.views + 1
       RETURNING 1`,
      [slug, day],
    );
  } catch (error) {
    // Nothing was counted, so give the address its view back.
    release();
    throw error;
  }
  if (prune) prunedDay = day;
  if (!rows.length) {
    release();
    return "not-found";
  }
  return "recorded";
}

/** An article's views in the last VIEW_REPORT_DAYS days, and in the last VIEW_TREND_DAYS of them. */
export type ArticleViewCounts = { total: number; recent: number };

/** No views in the period. */
export const noViews: ArticleViewCounts = { total: 0, recent: 0 };

/**
 * Views per article slug for the admin dashboard, which every admin role sees. Articles with no
 * views in the period are left out. Never shown on public pages.
 */
export async function listArticleViews(now = new Date()): Promise<Map<string, ArticleViewCounts>> {
  const session = await getAdminSession();
  if (!session) redirect("/admin");

  const day = siteDay(now);
  await queryRows(retired("$1::date"), [day]);
  const rows = await queryRows<{ slug: string } & ArticleViewCounts>(
    `SELECT article_slug AS slug, sum(views)::integer AS total,
            coalesce(sum(views) FILTER (WHERE day > $1::date - ${VIEW_TREND_DAYS}), 0)::integer AS recent
     FROM article_view_daily
     WHERE day > $1::date - ${VIEW_REPORT_DAYS} AND day <= $1::date
     GROUP BY article_slug`,
    [day],
  );
  return new Map(rows.map(({ slug, total, recent }) => [slug, { total, recent }]));
}
