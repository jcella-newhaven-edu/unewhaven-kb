import "server-only";
import { requireAdminPage } from "@/lib/admin/access";
import { clientHash } from "@/lib/client-hash";
import { siteDay } from "@/lib/date-format";
import { queryRows } from "@/lib/postgres";

const allowedWord = /^(?:[\p{L}\p{M}]{1,20}(?:[-'][\p{L}\p{M}]{1,20})*|2fa|365|m365|office365)$/u;

export function searchMissLabel(query: string) {
  if (query.length > 100 || !query.isWellFormed()) return null;
  const label = query.normalize("NFKC").toLowerCase()
    .replace(/\p{Dash_Punctuation}/gu, "-").replaceAll("’", "'")
    .trim().replace(/\s+/g, " ");
  const words = label.split(" ");
  if (label.length < 2 || label.length > 64 || words.length > 6 || !/\p{L}/u.test(label)) return null;
  if (!words.every((word) => word.length <= 24 && allowedWord.test(word))) return null;
  if (/^(?:bearer|token|api[- ]key|access[- ]key|secret)\b/.test(label)) return null;
  return label;
}

// Client hashes are kept for one day; see lib/client-hash.ts.
const labelsPerClient = 10;
const labelsPerDay = 500;

export async function recordSearchMiss(rawQuery: string, forwardedFor: string | null, now = new Date()) {
  const label = searchMissLabel(rawQuery);
  if (!label) return;
  const client = clientHash(forwardedFor, "search-miss");

  // $5 is the Connecticut day (siteDay), which article views and reader feedback count by too.
  // One statement, so no lock is needed; concurrent misses can pass the caps by a few rows.
  // Each client counts once per label a day and can add at most a few labels a day, so one
  // client can neither fill the day's labels nor inflate a label's count. Recorded labels stay.
  await queryRows(
    `WITH retired AS (
       DELETE FROM search_no_result_daily WHERE query_date < $5::date - 29
     ), retired_clients AS (
       DELETE FROM search_no_result_clients WHERE query_date < $5::date
     ), counted AS (
       INSERT INTO search_no_result_clients (query_date, client_hash, query)
       SELECT $5::date, $2::bytea, $1::text
       WHERE (
         SELECT count(*) FROM search_no_result_clients WHERE query_date = $5::date AND client_hash = $2
       ) < $3
         AND (
           EXISTS (SELECT 1 FROM search_no_result_daily WHERE query_date = $5::date AND query = $1)
           OR (SELECT count(*) FROM search_no_result_daily WHERE query_date = $5::date) < $4
         )
       ON CONFLICT DO NOTHING
       RETURNING 1
     )
     INSERT INTO search_no_result_daily (query_date, query)
     SELECT $5::date, $1::text WHERE EXISTS (SELECT 1 FROM counted)
     ON CONFLICT (query_date, query) DO UPDATE
     SET hits = LEAST(search_no_result_daily.hits + 1, 1000000)`,
    [label, client, labelsPerClient, labelsPerDay, siteDay(now)],
  );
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
