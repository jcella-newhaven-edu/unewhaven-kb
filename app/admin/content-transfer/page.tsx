import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { listAdminTopics } from "@/lib/admin/articles";
import { AdminGate, AdminHeader, AdminPage } from "../shell";
import TransferForms from "./transfer-forms";

export const metadata: Metadata = { title: "Import and export" };

export default function ContentTransferPage() {
  return (
    <AdminPage>
      <AdminGate render={async (session) => {
        // Administrators only; the import and export route checks again.
        if (session.role !== "admin") redirect("/admin");
        const topics = await listAdminTopics();

        return (
          <>
            <AdminHeader title="Import and export" session={session} section="content-transfer" />
            <TransferForms topics={topics} />
          </>
        );
      }} />
    </AdminPage>
  );
}
