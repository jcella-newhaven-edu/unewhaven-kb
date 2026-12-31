import "server-only";

/**
 * SQL for an optimistic-lock token: the timestamp `column`, a trusted SQL expression, in UTC to the
 * microsecond, such as "2026-12-31T14:05:09.123456Z". Forms send it back and the action compares
 * it with the same expression, so every token is written by this one function. VERSION in
 * lib/admin/validation.ts checks the format the forms send.
 */
export function versionToken(column: string) {
  return `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
}
