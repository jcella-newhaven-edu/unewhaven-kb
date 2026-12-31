import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { getAdminSession } from "@/lib/admin/auth";
import { queryRows } from "@/lib/postgres";
import type { SiteAlert } from "@/lib/site-alerts";
import { throttledLog } from "@/lib/throttled-log";

/** The cache tag the admin alert actions update. */
export const SITE_ALERTS_TAG = "site-alerts";

const fields = `id::text, severity, message, link_url AS "linkUrl", link_text AS "linkText",
  starts_at AS "startsAt", ends_at AS "endsAt"`;

/** What getUpcomingSiteAlerts() returns: the alerts, or that they couldn't be read. */
export type UpcomingSiteAlerts = { ok: true; alerts: SiteAlert[] } | { ok: false };

/** How long a failed read is cached, in seconds, so an outage doesn't send every page to the database. */
export const SITE_ALERTS_FAILURE_SECONDS = 5;

// The last list read successfully in this process. On globalThis, because pages and route handlers
// are bundled separately and each bundle gets its own copy of this module (see lib/throttled-log.ts).
const globalForAlerts = globalThis as typeof globalThis & {
  knowledgeBaseLastSiteAlerts?: { alerts: SiteAlert[] | null };
};
const lastGood = (globalForAlerts.knowledgeBaseLastSiteAlerts ??= { alerts: null });

/**
 * Alerts that haven't ended, for the public banner, which picks the ones active at render time
 * with activeSiteAlerts(). Scheduled alerts are included, so one that starts while this is cached
 * still shows on time. Admin changes update the tag at once; the short lifetime covers changes
 * made outside the app.
 *
 * A failed read doesn't throw. Thrown, the error would cross the cache boundary as a generic
 * error, and Next.js would print it with its stack on every request; returned, the real error is
 * logged here, at most once a minute. The cache stores what a failed read returns, replacing the
 * good list, so a failure returns the last list this process read successfully, if any, and
 * { ok: false } only when there is none. Either way the result is cached for a few seconds, so
 * the next read after that tries the database again; the first one that succeeds replaces the
 * remembered list, including after an admin change updated the tag. The banner picks the alerts
 * showing at each request, so a remembered alert still disappears when it ends.
 */
export async function getUpcomingSiteAlerts(): Promise<UpcomingSiteAlerts> {
  "use cache";
  cacheTag(SITE_ALERTS_TAG);

  try {
    const alerts = await queryRows<SiteAlert>(
      `SELECT ${fields} FROM site_alerts WHERE ends_at > statement_timestamp()
       ORDER BY starts_at, id LIMIT 50`,
    );
    lastGood.alerts = alerts;
    cacheLife({ stale: 30, revalidate: 60, expire: 300 });
    return { ok: true, alerts };
  } catch (error) {
    unstable_rethrow(error);
    // Only one cacheLife() runs per call: Next.js would use the shortest of several.
    cacheLife({ stale: SITE_ALERTS_FAILURE_SECONDS, revalidate: SITE_ALERTS_FAILURE_SECONDS, expire: SITE_ALERTS_FAILURE_SECONDS * 2 });
    // Shared by the banner and GET /api/site-alerts: at most one line a minute per process.
    throttledLog("error", "Service alerts could not be loaded.", { error });
    return lastGood.alerts ? { ok: true, alerts: lastGood.alerts } : { ok: false };
  }
}

/** Forgets the last list read successfully. For tests. */
export function resetLastSiteAlerts() {
  lastGood.alerts = null;
}

export type ManagedSiteAlert = SiteAlert & {
  updatedToken: string;
  createdByName: string | null;
  updatedByName: string | null;
  updatedAt: Date;
};

const managedFields = `s.id::text, s.severity, s.message, s.link_url AS "linkUrl", s.link_text AS "linkText",
  s.starts_at AS "startsAt", s.ends_at AS "endsAt", s.xmin::text AS "updatedToken", s.updated_at AS "updatedAt",
  creator.display_name AS "createdByName", updater.display_name AS "updatedByName"`;

const managedFrom = `site_alerts s
  LEFT JOIN admin_accounts creator ON creator.id = s.created_by
  LEFT JOIN admin_accounts updater ON updater.id = s.updated_by`;

// Only administrators manage alerts; editors and student workers can't post a site-wide banner.
async function requireAdministrator() {
  const session = await getAdminSession();
  if (session?.role !== "admin") redirect("/admin");
}

/**
 * Every alert that hasn't ended, by start time, then the 20 that ended most recently, the latest
 * first. For the admin pages, which sort each status again with alertsByStatus().
 */
export async function listManagedSiteAlerts(): Promise<ManagedSiteAlert[]> {
  await requireAdministrator();
  return queryRows<ManagedSiteAlert>(
    `(SELECT ${managedFields} FROM ${managedFrom} WHERE s.ends_at > statement_timestamp()
      ORDER BY s.starts_at, s.id)
     UNION ALL
     (SELECT ${managedFields} FROM ${managedFrom} WHERE s.ends_at <= statement_timestamp()
      ORDER BY s.ends_at DESC LIMIT 20)`,
  );
}

const uuidPattern = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

export function isAlertId(value: unknown): value is string {
  return typeof value === "string" && uuidPattern.test(value);
}

export async function getManagedSiteAlert(id: string): Promise<ManagedSiteAlert | null> {
  await requireAdministrator();
  if (!isAlertId(id)) return null;
  const [alert] = await queryRows<ManagedSiteAlert>(`SELECT ${managedFields} FROM ${managedFrom} WHERE s.id = $1`, [id]);
  return alert ?? null;
}
