import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/admin/auth";
import { queryRows } from "@/lib/postgres";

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

// Client hashes use a key that never leaves this process, so stored hashes can't be matched to
// addresses. A restart starts new hashes, which at most lets a client count again that day.
let clientHashKey: Buffer | undefined;
const labelsPerClient = 10;
const labelsPerDay = 500;

// Uses the last X-Forwarded-For entry, which the reverse proxy appends, or the socket address
// Next.js adds when there is no proxy. IPv6 clients are grouped by /64 prefix.
export function clientAddress(forwardedFor: string | null) {
  const address = forwardedFor?.split(",").at(-1)?.trim().toLowerCase() ?? "";
  const ipv4 = /^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/.exec(address);
  if (ipv4) return ipv4[1];
  if (!/^[\da-f:]+$/.test(address) || !address.includes(":")) return address;

  const [head, tail] = address.split("::");
  const front = head ? head.split(":") : [];
  const back = tail ? tail.split(":") : [];
  const zeros = Array.from({ length: Math.max(0, 8 - front.length - back.length) }, () => "0");
  const groups = tail === undefined ? front : [...front, ...zeros, ...back];
  return `${groups.slice(0, 4).map((group) => parseInt(group || "0", 16).toString(16)).join(":")}::/64`;
}

export async function recordSearchMiss(rawQuery: string, forwardedFor: string | null) {
  const label = searchMissLabel(rawQuery);
  if (!label) return;
  clientHashKey ??= randomBytes(32);
  const client = createHmac("sha256", clientHashKey).update(clientAddress(forwardedFor)).digest();

  // One statement, so no lock is needed; concurrent misses can pass the caps by a few rows.
  // Each client counts once per label a day and can add at most a few labels a day, so one
  // client can neither fill the day's labels nor inflate a label's count. Recorded labels stay.
  await queryRows(
    `WITH retired AS (
       DELETE FROM search_no_result_daily WHERE query_date < ${oldest}
     ), retired_clients AS (
       DELETE FROM search_no_result_clients WHERE query_date < ${today}
     ), counted AS (
       INSERT INTO search_no_result_clients (query_date, client_hash, query)
       SELECT ${today}, $2::bytea, $1::text
       WHERE (
         SELECT count(*) FROM search_no_result_clients WHERE query_date = ${today} AND client_hash = $2
       ) < $3
         AND (
           EXISTS (SELECT 1 FROM search_no_result_daily WHERE query_date = ${today} AND query = $1)
           OR (SELECT count(*) FROM search_no_result_daily WHERE query_date = ${today}) < $4
         )
       ON CONFLICT DO NOTHING
       RETURNING 1
     )
     INSERT INTO search_no_result_daily (query_date, query)
     SELECT ${today}, $1::text WHERE EXISTS (SELECT 1 FROM counted)
     ON CONFLICT (query_date, query) DO UPDATE
     SET hits = LEAST(search_no_result_daily.hits + 1, 1000000)`,
    [label, client, labelsPerClient, labelsPerDay],
  );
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
