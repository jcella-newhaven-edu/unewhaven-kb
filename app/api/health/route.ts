import { connection } from "next/server";
import { queryRows, withTimeout } from "@/lib/postgres";
import { throttledLog } from "@/lib/throttled-log";

const headers = { "Cache-Control": "no-store" };

// Well under the Compose health check's 10-second timeout and a monitor's usual 10 to 30 seconds,
// so a database that accepts connections but never answers reports 503 instead of hanging.
const timeoutMs = 2000;

// Container and uptime health check: GET /api/health
// Returns 200 only when PostgreSQL answers within 2 seconds. connection() keeps it out of the
// build, and the query skips every cache, so a database outage shows up as 503. The body is only
// the status: no version, build or error details, since anyone can request it.
export async function GET() {
  await connection();
  try {
    await withTimeout(queryRows("SELECT 1"), timeoutMs, `PostgreSQL did not answer within ${timeoutMs} ms.`);
    return Response.json({ status: "ok" }, { headers });
  } catch (error) {
    // Anyone can call this, so while PostgreSQL is down it logs once a minute, not on every call.
    throttledLog("error", "Health check failed.", { error });
    return Response.json({ status: "unavailable" }, { status: 503, headers });
  }
}
