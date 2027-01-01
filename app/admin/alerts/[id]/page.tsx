import { cache } from "react";
import { notFound } from "next/navigation";
import { getManagedSiteAlert } from "@/lib/data/site-alerts";
import { dateToWallTime } from "@/lib/date-format";
import { AdminBackLink, AdminGate, AdminHeader, AdminPage, adminDetailsMetadata } from "../../shell";
import AlertForm from "../alert-form";

// Once per request: the tab title and the page look the alert up alike.
const findAlert = cache(getManagedSiteAlert);

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return adminDetailsMetadata("alerts", "Edit service alert", async () => findAlert((await params).id));
}

export default function EditAdminAlert({ params }: { params: Promise<{ id: string }> }) {
  return (
    <AdminPage>
      <AdminGate section="alerts" render={async () => {
        const alert = await findAlert((await params).id);
        if (!alert) notFound();

        return (
          <>
            <AdminHeader title="Edit service alert">
              <AdminBackLink section="alerts" />
            </AdminHeader>
            <AlertForm
              key={`${alert.id}:${alert.updatedToken}`}
              alert={{
                id: alert.id,
                updatedToken: alert.updatedToken,
                severity: alert.severity,
                message: alert.message,
                linkUrl: alert.linkUrl ?? "",
                linkText: alert.linkText ?? "",
                startsAt: dateToWallTime(alert.startsAt),
                endsAt: dateToWallTime(alert.endsAt),
              }}
            />
          </>
        );
      }} />
    </AdminPage>
  );
}
