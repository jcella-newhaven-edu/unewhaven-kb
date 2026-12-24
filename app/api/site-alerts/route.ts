import { unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { getUpcomingSiteAlerts } from "@/lib/data/site-alerts";
import { bannerAlerts } from "@/lib/site-alerts";
import { throttledLog } from "@/lib/throttled-log";

const headers = { "Cache-Control": "no-store" };

function unavailable() {
  // The banner keeps what it shows.
  return Response.json({ error: "Service alerts are unavailable." }, { status: 503, headers });
}

// The service alerts showing now, for the banner to refresh itself after client-side navigation:
// GET /api/site-alerts returns { alerts: [{ id, severity, message, linkUrl, linkText }] }, at most
// three, most severe first, exactly as the server-rendered banner shows them. Scheduled and ended
// alerts, times and authors are never included. connection() keeps it out of the build, so the
// build needs no database; the list comes from the same cache as the banner and is filtered by
// the time of each request, and the response itself is never cached. If the alerts can't be read,
// getUpcomingSiteAlerts() returns the last list this process read, or, with none, a failure, and
// then this answers 503; getUpcomingSiteAlerts() logs that failure itself.
export async function GET() {
  await connection();
  try {
    const upcoming = await getUpcomingSiteAlerts();
    if (!upcoming.ok) return unavailable();
    return Response.json({ alerts: bannerAlerts(upcoming.alerts, new Date()) }, { headers });
  } catch (error) {
    unstable_rethrow(error);
    // Not expected: getUpcomingSiteAlerts() returns its failures. At most one line a minute.
    throttledLog("error", "Service alerts could not be shown.", { error });
    return unavailable();
  }
}
