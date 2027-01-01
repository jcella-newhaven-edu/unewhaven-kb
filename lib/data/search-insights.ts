import "server-only";
import { requireAdminPage } from "@/lib/admin/access";
import { createDailyClientCaps } from "@/lib/daily-client-caps";
import { siteDay } from "@/lib/date-format";
import { queryRows } from "@/lib/postgres";
import { onlyExclusions } from "@/lib/search-audience";

// A word may start with "-", which excludes it from the search, so a search of only exclusions,
// which finds nothing, is listed too.
const allowedWord = /^-?(?:[\p{L}\p{M}]{1,20}(?:[-'][\p{L}\p{M}]{1,20})*|2fa|365|m365|office365)$/u;

const codePoints = (text: string) => [...text].length;

export function searchMissLabel(query: string) {
  if (query.length > 100 || !query.isWellFormed()) return null;
  // Only an ASCII "-" at the start of a word excludes it from the search, so any other dash there
  // (an en or em dash, as phones type for "--", or a fullwidth one, which NFKC would turn into "-")
  // is dropped rather than recorded as an exclusion the search never made.
  const label = query.replace(/(^|\s)(?!-)\p{Dash_Punctuation}+/gu, "$1").normalize("NFKC").toLowerCase()
    .replace(/\p{Dash_Punctuation}/gu, "-").replaceAll("’", "'")
    .trim().replace(/\s+/g, " ");
  const words = label.split(" ");
  // Lengths count code points, as the database's char_length() does, so a letter outside the Basic
  // Multilingual Plane, which is two UTF-16 units, counts once here too.
  const length = codePoints(label);
  if (length < 2 || length > 64 || words.length > 6 || !/\p{L}/u.test(label)) return null;
  if (!words.every((word) => codePoints(word) <= 24 && allowedWord.test(word))) return null;
  if (/^(?:bearer|token|api[- ]key|access[- ]key|secret)\b/.test(label.replace(/(^| )-/g, "$1"))) return null;
  return label;
}

/**
 * The words of a recorded label that a guide could answer: the label without its excluded words,
 * or null for a search of only exclusions and filler words such as "the", which no guide or
 * keyword can answer (the rule searchArticles uses to find nothing for it).
 */
export function missLookup(label: string) {
  if (onlyExclusions(label)) return null;
  return label.split(" ").filter((word) => !word.startsWith("-")).join(" ");
}

/** Labels each client address can add per Connecticut day. */
const labelsPerClient = 10;
/** Labels recorded per Connecticut day. Past this, only labels already recorded that day count. */
const labelsPerDay = 500;
/** Address and label pairs (and addresses) remembered for today. Past this, new ones are dropped for the day. */
const maxRememberedClients = 100_000;

// Which labels each client address added today, and how many, keyed by keyed hash (see
// lib/client-hash.ts and lib/daily-client-caps.ts). Kept only in this process, as for article views
// and reader feedback: the database holds only each day's labels and counts, never anything about
// who searched. A restart forgets it, which at most lets an address count again that day.
const perLabel = createDailyClientCaps({ purpose: "search-miss", perScope: 1, maxKeys: maxRememberedClients });
const perClient = createDailyClientCaps({ purpose: "search-miss-total", perScope: labelsPerClient, maxKeys: maxRememberedClients });

/** Forgets today's per-address caps. For tests. */
export function resetSearchMissCaps() {
  perLabel.reset();
  perClient.reset();
}

/**
 * Counts a search that found nothing under its label for today, the Connecticut day (siteDay),
 * which article views and reader feedback count by too. Each client counts once per label a day
 * and can add at most a few labels a day, so one client can neither fill the day's labels nor
 * inflate a label's count. Recorded labels stay for 30 days.
 */
export async function recordSearchMiss(rawQuery: string, forwardedFor: string | null, now = new Date()) {
  const label = searchMissLabel(rawQuery);
  if (!label) return;
  // The app decides the day, so the in-memory caps and the stored counts always agree on it.
  const day = siteDay(now);
  const once = perLabel.claim(label, forwardedFor, day);
  if (once.status !== "claimed") return;
  const allowance = perClient.claim("", forwardedFor, day);
  if (allowance.status !== "claimed") {
    once.release();
    return;
  }

  let rows: unknown[];
  try {
    // One statement, so no lock is needed; concurrent misses can pass the daily cap by a few rows.
    rows = await queryRows(
      `WITH retired AS (
         DELETE FROM search_no_result_daily WHERE query_date < $2::date - 29
       )
       INSERT INTO search_no_result_daily (query_date, query)
       SELECT $2::date, $1::text
       WHERE EXISTS (SELECT 1 FROM search_no_result_daily WHERE query_date = $2::date AND query = $1)
          OR (SELECT count(*) FROM search_no_result_daily WHERE query_date = $2::date) < $3
       ON CONFLICT (query_date, query) DO UPDATE
       SET hits = LEAST(search_no_result_daily.hits + 1, 1000000)
       RETURNING 1`,
      [label, day, labelsPerDay],
    );
  } catch (error) {
    // Nothing was counted, so give the address its label back.
    once.release();
    allowance.release();
    throw error;
  }
  // A label refused because the day is full doesn't use up the address's own allowance either.
  if (!rows.length) {
    once.release();
    allowance.release();
  }
}

export async function listSearchMisses(now = new Date()) {
  await requireAdminPage("admin");

  const day = siteDay(now);
  await queryRows("DELETE FROM search_no_result_daily WHERE query_date < $1::date - 29", [day]);
  return queryRows<{ query: string; count: number; date: string }>(
    `SELECT query, sum(hits)::integer AS count, to_char(max(query_date), 'YYYY-MM-DD') AS date
     FROM search_no_result_daily WHERE query_date >= $1::date - 29
     GROUP BY query ORDER BY count DESC, max(query_date) DESC, query LIMIT 100`,
    [day],
  );
}
