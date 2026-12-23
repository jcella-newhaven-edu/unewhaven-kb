import { connection } from "next/server";
import { queryRows } from "@/lib/postgres";

const headers = { "Cache-Control": "no-store" };

// Container health check: GET /api/health
// Returns 200 only when PostgreSQL answers now. connection() keeps it out of the build,
// and the query skips every cache, so a database outage shows up as 503.
export async function GET() {
  await connection();
  try {
    await queryRows("SELECT 1");
    return Response.json({ status: "ok" }, { headers });
  } catch (error) {
    console.error("Health check failed:", error instanceof Error ? error.message : error);
    return Response.json({ status: "unavailable" }, { status: 503, headers });
  }
}
