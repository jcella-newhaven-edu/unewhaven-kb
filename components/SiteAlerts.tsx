import { unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { getUpcomingSiteAlerts } from "@/lib/data/site-alerts";
import { bannerAlerts, type BannerAlert } from "@/lib/site-alerts";
import { throttledLog } from "@/lib/throttled-log";
import LiveSiteAlerts from "./LiveSiteAlerts";

/**
 * The service alert banner for the root layout. Render it inside <Suspense>: connection() keeps it
 * out of the build, so the build needs no database, and picks the active alerts per request from
 * the cached list for the first paint. LiveSiteAlerts then keeps them current during client-side
 * navigation. If the alerts can't be read, the page shows no banner rather than an error, and the
 * banner can still appear on a later check.
 */
export default async function SiteAlerts() {
  await connection();
  let alerts: BannerAlert[] = [];
  try {
    alerts = bannerAlerts(await getUpcomingSiteAlerts(), new Date());
  } catch (error) {
    unstable_rethrow(error);
    // At most one line a minute, shared with GET /api/site-alerts, while the database is down.
    throttledLog("error", "Service alerts could not be loaded.", { error });
  }
  return <LiveSiteAlerts initialAlerts={alerts} />;
}
