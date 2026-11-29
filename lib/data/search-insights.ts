import "server-only";
import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/admin/auth";
import { queryRows, withTransaction } from "@/lib/postgres";

const today = "(statement_timestamp() AT TIME ZONE 'UTC')::date";
const oldest = `${today} - 29`;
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

export async function recordSearchMiss(rawQuery: string) {
  const label = searchMissLabel(rawQuery);
  if (!label) return;

  await withTransaction(async (client) => {
    // Serialize the per-day capacity check with inserts across app instances.
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('unewhaven-kb:search-insights', 0))");
    await client.query(`DELETE FROM search_no_result_daily WHERE query_date < ${oldest}`);
    await client.query(
      `WITH day AS (SELECT ${today} AS value)
       INSERT INTO search_no_result_daily (query_date, query)
       SELECT day.value, $1 FROM day
       WHERE EXISTS (
         SELECT 1 FROM search_no_result_daily WHERE query_date = day.value AND query = $1
       ) OR (
         SELECT count(*) FROM search_no_result_daily WHERE query_date = day.value
       ) < 500
       ON CONFLICT (query_date, query) DO UPDATE
       SET hits = LEAST(search_no_result_daily.hits + 1, 1000000)`,
      [label],
    );
  });
}

export async function listSearchMisses() {
  const session = await getAdminSession();
  if (session?.role !== "admin") redirect("/admin");

  await queryRows(`DELETE FROM search_no_result_daily WHERE query_date < ${oldest}`);
  return queryRows<{ query: string; count: number; date: string }>(
    `SELECT query, sum(hits)::integer AS count, to_char(max(query_date), 'YYYY-MM-DD') AS date
     FROM search_no_result_daily WHERE query_date >= ${oldest}
     GROUP BY query ORDER BY count DESC, max(query_date) DESC, query LIMIT 100`,
  );
}
