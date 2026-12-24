import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Chip } from "@heroui/react";
import { PlusIcon } from "@heroicons/react/24/outline";
import { listManagedSiteAlerts, type ManagedSiteAlert } from "@/lib/data/site-alerts";
import {
  ALERT_DEFAULT_LINK_TEXT,
  ALERT_MAX_SHOWN,
  alertStatus,
  formatAlertTime,
  severityLabel,
  type AlertSeverity,
  type AlertStatus,
} from "@/lib/site-alerts";
import { adminStyles, adminTable } from "../admin-styles";
import { AdminGate, AdminHeader, AdminPage } from "../shell";
import { AdminEditLink } from "../table-sort";
import { DeleteAlert, EndAlert } from "./alert-controls";

export const metadata: Metadata = { title: "Service alerts" };

const savedMessages: Record<string, string> = {
  created: "Alert posted.",
  updated: "Alert saved.",
  ended: "Alert ended. It no longer shows.",
  deleted: "Alert deleted.",
};

const groups: { status: AlertStatus; title: string; empty: string }[] = [
  { status: "active", title: "Showing now", empty: "No alerts are showing." },
  { status: "scheduled", title: "Scheduled", empty: "No alerts are scheduled." },
  { status: "ended", title: "Ended recently", empty: "No alerts have ended." },
];

const severityColor: Record<AlertSeverity, "danger" | "warning" | "accent"> = {
  outage: "danger",
  warning: "warning",
  info: "accent",
};

function AlertTime({ date }: { date: Date }) {
  return <time dateTime={date.toISOString()}>{formatAlertTime(date)}</time>;
}

function AlertTable({ alerts, status, title }: { alerts: ManagedSiteAlert[]; status: AlertStatus; title: string }) {
  return (
    <table className={adminTable.table} aria-label={title}>
      <thead className={adminTable.head}>
        <tr>
          <th scope="col" className={`${adminTable.column} w-[40%]`}>Alert</th>
          <th scope="col" className={adminTable.column}>Starts</th>
          <th scope="col" className={adminTable.column}>Ends</th>
          <th scope="col" className={`${adminTable.column} w-44`}>Actions</th>
        </tr>
      </thead>
      <tbody className={adminTable.body}>
        {alerts.map((alert) => (
          <tr key={alert.id} className={adminTable.row}>
            <th scope="row" className={adminTable.name}>
              <div className="grid justify-items-start gap-1.5 font-normal">
                <Chip color={severityColor[alert.severity]} variant="soft" size="sm">
                  <Chip.Label>{severityLabel(alert.severity)}</Chip.Label>
                </Chip>
                <span className="text-[0.9375rem] text-kb-heading">{alert.message}</span>
                {alert.linkUrl && (
                  <span className={adminStyles.rowDetail}>
                    Link: {alert.linkText || ALERT_DEFAULT_LINK_TEXT} ({alert.linkUrl})
                  </span>
                )}
                <span className={adminStyles.rowDetail}>
                  {alert.updatedByName ? `Last changed by ${alert.updatedByName}` : "Last changed by a removed account"}
                </span>
              </div>
            </th>
            <td data-label="Starts" className={adminTable.cell}><AlertTime date={alert.startsAt} /></td>
            <td data-label="Ends" className={adminTable.cell}><AlertTime date={alert.endsAt} /></td>
            <td data-label="Actions" className={adminTable.cell}>
              <div className="flex flex-wrap items-start gap-1">
                <AdminEditLink href={`/admin/alerts/${alert.id}`} title={alert.message} />
                {status === "active" && <EndAlert id={alert.id} message={alert.message} />}
                <DeleteAlert id={alert.id} message={alert.message} />
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function AdminAlerts({ searchParams }: { searchParams: Promise<{ saved?: string | string[] }> }) {
  return (
    <AdminPage>
      <AdminGate render={async (session) => {
        if (session.role !== "admin") redirect("/admin");
        const [alerts, query] = await Promise.all([listManagedSiteAlerts(), searchParams]);
        const now = new Date();
        const byStatus = Object.groupBy(alerts, (alert) => alertStatus(alert, now));
        const active = byStatus.active ?? [];
        const saved = typeof query.saved === "string" ? savedMessages[query.saved] : undefined;

        return (
          <>
            <AdminHeader
              title="Service alerts"
              session={session}
              section="alerts"
              actions={(
                <Link href="/admin/alerts/new" className={adminStyles.primaryLink} prefetch={false}>
                  <PlusIcon aria-hidden="true" />
                  New alert
                </Link>
              )}
            />
            {saved && <p className={adminStyles.notice} role="status">{saved}</p>}
            <p className="mb-4 max-w-3xl text-sm text-kb-muted">
              Alerts show in a banner at the top of every page, including these admin pages, from their start time until
              their end time. At most {ALERT_MAX_SHOWN} show at once, outages first. Only administrators can post them.
            </p>
            {active.length > ALERT_MAX_SHOWN && (
              <p className={adminStyles.notice} role="status">
                {active.length} alerts are active, but only {ALERT_MAX_SHOWN} show. End the ones that are no longer needed.
              </p>
            )}
            <div className="grid gap-6">
              {groups.map(({ status, title, empty }) => {
                const entries = byStatus[status] ?? [];
                return (
                  <section key={status} aria-labelledby={`alerts-${status}`} className={adminStyles.directory}>
                    <h2 id={`alerts-${status}`} className="border-b border-kb-line px-4 py-3 text-[0.9375rem] font-semibold text-kb-heading">
                      {title} <span className="text-xs font-normal text-kb-muted">{entries.length}</span>
                    </h2>
                    {entries.length
                      ? <AlertTable alerts={entries} status={status} title={title} />
                      : <p className={adminStyles.emptyResults}>{empty}</p>}
                  </section>
                );
              })}
            </div>
          </>
        );
      }} />
    </AdminPage>
  );
}
