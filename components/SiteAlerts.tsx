import { connection } from "next/server";
import { getUpcomingSiteAlerts } from "@/lib/data/site-alerts";
import { log } from "@/lib/log";
import SiteAlertBanner from "./SiteAlertBanner";

/**
 * The service alert banner for the root layout. Render it inside <Suspense>: connection() keeps it
 * out of the build, so the build needs no database, and picks the active alerts per request from
 * the cached list. If the alerts can't be read, the page shows no banner rather than an error.
 */
export default async function SiteAlerts() {
  await connection();
  let alerts;
  try {
    alerts = await getUpcomingSiteAlerts();
  } catch (error) {
    log("error", "Service alerts could not be loaded.", { error });
    return null;
  }
  return <SiteAlertBanner alerts={alerts} now={new Date()} />;
}
