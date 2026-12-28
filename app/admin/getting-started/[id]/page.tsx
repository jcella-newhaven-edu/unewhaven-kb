import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { listRelatedGuideOptions } from "@/lib/admin/articles";
import { getManagedGettingStartedGroup } from "@/lib/admin/getting-started";
import { canPublish } from "@/lib/admin/roles";
import { AdminBackLink, AdminGate, AdminHeader, AdminPage } from "../../shell";
import GroupForm from "../group-form";

export const metadata: Metadata = { title: "Edit getting started group" };

export default function EditGettingStartedGroup({ params }: { params: Promise<{ id: string }> }) {
  return (
    <AdminPage>
      <AdminGate render={async (session) => {
        if (!canPublish(session.role)) redirect("/admin");
        const group = await getManagedGettingStartedGroup((await params).id);
        if (!group) notFound();
        // The chosen guides are offered whatever their state, so the form can name one in the trash.
        const options = await listRelatedGuideOptions(group.guideSlugs);

        return (
          <>
            <AdminHeader title="Edit getting started group" session={session} section="getting-started">
              <AdminBackLink section="getting-started" />
            </AdminHeader>
            <GroupForm
              key={`${group.id}:${group.updatedToken}`}
              group={{
                id: group.id,
                updatedToken: group.updatedToken,
                slug: group.slug,
                title: group.title,
                intro: group.intro,
                externalUrl: group.externalUrl,
                published: group.published,
                guideSlugs: group.guideSlugs,
              }}
              options={options}
            />
          </>
        );
      }} />
    </AdminPage>
  );
}
