import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AdminBackLink, AdminGate, AdminHeader, AdminPage } from "../../shell";
import AlertForm from "../alert-form";

export const metadata: Metadata = { title: "New service alert" };

export default function NewAdminAlert() {
  return (
    <AdminPage>
      <AdminGate section="alerts" render={(session) => {
        if (session.role !== "admin") redirect("/admin");
        return (
          <>
            <AdminHeader title="New service alert">
              <AdminBackLink section="alerts" />
            </AdminHeader>
            <AlertForm />
          </>
        );
      }} />
    </AdminPage>
  );
}
