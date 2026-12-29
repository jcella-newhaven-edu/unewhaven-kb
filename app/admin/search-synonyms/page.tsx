import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Chip } from "@heroui/react";
import { PlusIcon } from "@heroicons/react/20/solid";
import { listSynonymGroups } from "@/lib/data/search-synonyms";
import { SYNONYM_GROUPS_MAX } from "@/lib/search-synonyms";
import { adminStyles, adminTable } from "../admin-styles";
import { ClearNoticeQuery } from "../clear-notice-query";
import { AdminEditLink } from "../row-actions";
import SiteTime from "../site-time";
import { AdminGate, AdminHeader, AdminPage } from "../shell";
import DeleteSynonymGroup from "./delete-group";

export const metadata: Metadata = { title: "Search synonyms" };

const savedMessages: Record<string, string> = {
  created: "Synonym group added. It applies from the next search.",
  updated: "Synonym group saved. The change applies from the next search.",
  deleted: "Synonym group deleted.",
};

export default function AdminSearchSynonyms({ searchParams }: { searchParams: Promise<{ saved?: string | string[] }> }) {
  return (
    <AdminPage>
      <AdminGate section="search-synonyms" render={async (session) => {
        if (session.role !== "admin") redirect("/admin");
        const [groups, query] = await Promise.all([listSynonymGroups(), searchParams]);
        const saved = typeof query.saved === "string" ? savedMessages[query.saved] : undefined;
        const full = groups.length >= SYNONYM_GROUPS_MAX;

        return (
          <>
            <AdminHeader
              title="Search synonyms"
              actions={full ? undefined : (
                <Link href="/admin/search-synonyms/new" className={adminStyles.primaryLink} prefetch={false}>
                  <PlusIcon aria-hidden="true" />
                  New synonym group
                </Link>
              )}
            />
            {saved && <p className={adminStyles.notice} role="status">{saved}</p>}
            <ClearNoticeQuery names={["saved"]} />
            <div className="mb-4 grid max-w-3xl gap-2 text-sm text-kb-muted">
              <p>
                Each group lists words that mean the same thing to people searching. When a search finds fewer than a full
                page of guides and uses a term from a group, it also looks for the group’s other terms, after the guides
                that matched what was typed.
              </p>
              <p>
                For a word that belongs to one guide, such as a product name, add it to that guide’s search keywords
                instead. <Link href="/admin/search-insights" className={adminStyles.backLink} prefetch={false}>Search insights</Link>
                {" "}lists searches that found nothing.
              </p>
            </div>
            {full && (
              <p className={adminStyles.notice} role="status">
                There are {SYNONYM_GROUPS_MAX} groups, the most allowed. Delete or merge some to add another.
              </p>
            )}
            <div className={adminStyles.directory}>
              {groups.length ? (
                <table className={adminTable.table} aria-label="Synonym groups">
                  <thead className={adminTable.head}>
                    <tr>
                      <th scope="col" className={`${adminTable.column} w-[55%] rounded-ss-xl`}>Terms</th>
                      <th scope="col" className={adminTable.column}>Last changed</th>
                      <th scope="col" className={`${adminTable.column} w-36 rounded-se-xl`}>Actions</th>
                    </tr>
                  </thead>
                  <tbody className={adminTable.body}>
                    {groups.map((group) => {
                      const label = group.terms.join(", ");
                      return (
                        <tr key={group.id} className={adminTable.row}>
                          <th scope="row" className={adminTable.name}>
                            {/* Each term a HeroUI Chip, the site's static label, in a list that says how many. */}
                            <ul className="flex flex-wrap gap-1.5 font-normal">
                              {group.terms.map((term) => (
                                <li key={term} className="max-w-full">
                                  <Chip variant="soft" size="lg" className="max-w-full font-normal text-kb-heading">
                                    <Chip.Label className="wrap-anywhere whitespace-normal">{term}</Chip.Label>
                                  </Chip>
                                </li>
                              ))}
                            </ul>
                          </th>
                          <td data-label="Last changed" className={adminTable.cell}>
                            <SiteTime date={group.updatedAt} />
                            <span className={adminStyles.rowDetail}>
                              {group.updatedByName ? `by ${group.updatedByName}` : "Built in, or by a removed account"}
                            </span>
                          </td>
                          <td className={adminTable.actions}>
                            <div className={adminTable.actionList}>
                              <AdminEditLink href={`/admin/search-synonyms/${group.id}`} title={label} />
                              <DeleteSynonymGroup id={group.id} label={label} />
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : (
                <p className={adminStyles.emptyResults}>There are no synonym groups. Search matches only the words people type.</p>
              )}
            </div>
          </>
        );
      }} />
    </AdminPage>
  );
}
