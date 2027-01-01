import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { listSynonymGroups } from "@/lib/data/search-synonyms";
import { linkedSynonymTerm, SYNONYM_TERM_MAX_LENGTH, SYNONYM_TERMS_MAX } from "@/lib/search-synonyms";
import AdminFeedback from "../../admin-feedback";
import { adminStyles } from "../../admin-styles";
import { AdminBackLink, AdminGate, AdminHeader, AdminPage } from "../../shell";
import SynonymForm from "../synonym-form";

export const metadata: Metadata = { title: "New synonym group" };

/**
 * A new group. Search insights' Add as synonym opens this with ?term=, which starts the terms field
 * with that term, and lists the existing groups it could go in instead. Search insights offers the
 * link only for searches that can be a term.
 */
export default function NewSynonymGroup({ searchParams }: { searchParams: Promise<{ term?: string | string[] }> }) {
  return (
    <AdminPage>
      <AdminGate section="search-synonyms" render={async (session) => {
        if (session.role !== "admin") redirect("/admin");
        const linked = (await searchParams).term;
        const term = linkedSynonymTerm(linked);
        // A link with a term that can't be one, such as a hand-edited one, says so rather than
        // opening an empty form without a word.
        const unusable = linked !== undefined && term === null;
        const groups = term ? await listSynonymGroups() : [];
        const containing = term ? groups.find(({ terms }) => terms.includes(term)) : undefined;
        const others = groups.filter((group) => group !== containing && group.terms.length < SYNONYM_TERMS_MAX);

        return (
          <>
            <AdminHeader title="New synonym group">
              <AdminBackLink section="search-synonyms" />
            </AdminHeader>
            {unusable && (
              <AdminFeedback status="warning" role="status" className="mb-5 max-w-3xl">
                That search can’t be used as a synonym term. Terms are up to {SYNONYM_TERM_MAX_LENGTH} characters and need a
                letter or number. Enter the terms below instead.
              </AdminFeedback>
            )}
            {containing && (
              <AdminFeedback status="accent" className="mb-5 max-w-3xl">
                “{term}” is already in the group {containing.terms.join(", ")}.{" "}
                <Link href={`/admin/search-synonyms/${containing.id}`} className={adminStyles.backLink} prefetch={false}>
                  Edit that group
                </Link>
              </AdminFeedback>
            )}
            {term && <p className="mb-4 max-w-3xl text-sm text-kb-muted">Add the words that mean the same as “{term}” after it.</p>}
            {/* A different ?term= starts the form again with that term. */}
            <SynonymForm key={term ?? ""} initialText={term ? `${term}, ` : ""} />
            {term && others.length > 0 && (
              <section aria-labelledby="existing-groups" className="mt-8 grid max-w-3xl gap-3">
                <h2 id="existing-groups" className={adminStyles.sectionHeading}>
                  Or add “{term}” to an existing group
                </h2>
                <ul className="grid gap-2">
                  {others.map((group) => (
                    <li key={group.id}>
                      <Link
                        href={`/admin/search-synonyms/${group.id}?${new URLSearchParams({ add: term })}`}
                        className={`${adminStyles.textAction} min-h-11 wrap-anywhere`}
                        prefetch={false}
                      >
                        {group.terms.join(", ")}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        );
      }} />
    </AdminPage>
  );
}
