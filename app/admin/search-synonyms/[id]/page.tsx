import { cache } from "react";
import { notFound } from "next/navigation";
import { getSynonymGroup } from "@/lib/data/search-synonyms";
import { linkedSynonymTerm } from "@/lib/search-synonyms";
import { AdminBackLink, AdminGate, AdminHeader, AdminPage, adminDetailsMetadata } from "../../shell";
import SynonymForm from "../synonym-form";

// Once per request: the tab title and the page look the group up alike.
const findGroup = cache(getSynonymGroup);

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return adminDetailsMetadata("search-synonyms", "Edit synonym group", async () => findGroup((await params).id));
}

/** Edits a group. ?add= from the new group page adds that term to the end of the terms field. */
export default function EditSynonymGroup({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ add?: string | string[] }>;
}) {
  return (
    <AdminPage>
      <AdminGate section="search-synonyms" render={async () => {
        const [{ id }, query] = await Promise.all([params, searchParams]);
        const group = await findGroup(id);
        if (!group) notFound();
        const added = linkedSynonymTerm(query.add);
        const terms = added && !group.terms.includes(added) ? [...group.terms, added] : group.terms;

        return (
          <>
            <AdminHeader title="Edit synonym group">
              <AdminBackLink section="search-synonyms" />
            </AdminHeader>
            {terms !== group.terms && (
              <p className="mb-4 max-w-3xl text-sm text-kb-muted">“{added}” has been added to the end of the terms. Save to keep it.</p>
            )}
            <SynonymForm
              // A different ?add= starts the form again from its own terms.
              key={`${group.id}:${group.updatedToken}:${added ?? ""}`}
              group={{ id: group.id, updatedToken: group.updatedToken, terms: group.terms }}
              initialText={terms.join(", ")}
            />
          </>
        );
      }} />
    </AdminPage>
  );
}
