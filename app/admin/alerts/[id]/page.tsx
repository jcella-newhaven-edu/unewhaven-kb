import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getManagedSiteAlert } from "@/lib/data/site-alerts";
import { dateToWallTime } from "@/lib/site-alerts";
import { AdminBackLink, AdminGate, AdminHeader, AdminPage } from "../../shell";
import AlertForm from "../alert-form";

export const metadata: Metadata = { title: "Edit service alert" };

export default function EditAdminAlert({ params }: { params: Promise<{ id: string }> }) {
  return (
    <AdminPage>
      <AdminGate render={async (session) => {
        if (session.role !== "admin") redirect("/admin");
        const { id } = await params;
        const alert = await getManagedSiteAlert(id);
        if (!alert) notFound();

        return (
          <>
            <AdminHeader title="Edit service alert" session={session} section="alerts">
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
