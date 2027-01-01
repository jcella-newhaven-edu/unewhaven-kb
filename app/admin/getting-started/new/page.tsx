import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { listRelatedGuideOptions } from "@/lib/admin/articles";
import { canPublish } from "@/lib/admin/roles";
import { GETTING_STARTED_TITLE_MAX } from "@/lib/getting-started";
import { AdminBackLink, AdminGate, AdminHeader, AdminPage } from "../../shell";
import GroupForm from "../group-form";

export const metadata: Metadata = { title: "New getting started group" };

/** A new group. The list page's suggestion opens this with ?title=, which starts the title field. */
export default function NewGettingStartedGroup({ searchParams }: { searchParams: Promise<{ title?: string | string[] }> }) {
  return (
    <AdminPage>
      <AdminGate section="getting-started" render={async (session) => {
        if (!canPublish(session.role)) redirect("/admin");
        const [{ title }, options] = await Promise.all([searchParams, listRelatedGuideOptions()]);
        const initialTitle = typeof title === "string" && title.isWellFormed() ? title.trim().slice(0, GETTING_STARTED_TITLE_MAX) : "";

        return (
          <>
            <AdminHeader title="New getting started group">
              <AdminBackLink section="getting-started" />
            </AdminHeader>
            {/* A different ?title= starts the form again with that title. */}
            <GroupForm key={initialTitle} options={options} initialTitle={initialTitle} />
          </>
        );
      }} />
    </AdminPage>
  );
}
