import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getSynonymGroup } from "@/lib/data/search-synonyms";
import { linkedSynonymTerm } from "@/lib/search-synonyms";
import { AdminBackLink, AdminGate, AdminHeader, AdminPage } from "../../shell";
import SynonymForm from "../synonym-form";

export const metadata: Metadata = { title: "Edit synonym group" };

/** Edits a group. ?add= from the new group page adds that term to the end of the terms field. */
export default function EditSynonymGroup({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ add?: string | string[] }>;
}) {
  return (
    <AdminPage>
      <AdminGate render={async (session) => {
        if (session.role !== "admin") redirect("/admin");
        const [{ id }, query] = await Promise.all([params, searchParams]);
        const group = await getSynonymGroup(id);
        if (!group) notFound();
        const added = linkedSynonymTerm(query.add);
        const terms = added && !group.terms.includes(added) ? [...group.terms, added] : group.terms;

        return (
          <>
            <AdminHeader title="Edit synonym group" session={session} section="search-synonyms">
              <AdminBackLink section="search-synonyms" />
            </AdminHeader>
            {terms !== group.terms && (
              <p className="mb-4 max-w-3xl text-sm text-kb-muted">“{added}” has been added to the end of the terms. Save to keep it.</p>
            )}
            <SynonymForm
              key={`${group.id}:${group.updatedToken}`}
              group={{ id: group.id, updatedToken: group.updatedToken, terms: group.terms }}
              initialText={terms.join(", ")}
            />
          </>
        );
      }} />
    </AdminPage>
  );
}
