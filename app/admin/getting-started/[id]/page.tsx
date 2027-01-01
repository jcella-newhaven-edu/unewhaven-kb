import { cache } from "react";
import { notFound } from "next/navigation";
import { listRelatedGuideOptions } from "@/lib/admin/articles";
import { getManagedGettingStartedGroup } from "@/lib/admin/getting-started";
import { AdminBackLink, AdminGate, AdminHeader, AdminPage, adminDetailsMetadata } from "../../shell";
import GroupForm from "../group-form";

// Once per request: the tab title and the page look the group up alike.
const findGroup = cache(getManagedGettingStartedGroup);

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return adminDetailsMetadata("getting-started", "Edit getting started group", async () => findGroup((await params).id));
}

export default function EditGettingStartedGroup({ params }: { params: Promise<{ id: string }> }) {
  return (
    <AdminPage>
      <AdminGate section="getting-started" render={async () => {
        const group = await findGroup((await params).id);
        if (!group) notFound();
        // The chosen guides are offered whatever their state, so the form can name one in the trash.
        const options = await listRelatedGuideOptions(group.guideSlugs);

        return (
          <>
            <AdminHeader title="Edit getting started group">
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
