import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { shortDate } from "@/lib/date-format";
import { listSearchMisses } from "@/lib/data/search-insights";
import { linkedSynonymTerm } from "@/lib/search-synonyms";
import { adminStyles, adminTable } from "../admin-styles";
import { AdminGate, AdminHeader, AdminPage } from "../shell";

export const metadata: Metadata = { title: "Search insights" };

// Text links rather than row buttons: they open other pages. Tall enough to tap on phones.
const rowLink = `${adminStyles.backLink} inline-flex min-h-8 items-center max-[52rem]:min-h-11`;

export default function AdminSearchInsights() {
  return (
    <AdminPage>
      <AdminGate render={async (session) => {
        if (session.role !== "admin") redirect("/admin");
        const misses = await listSearchMisses();

        return (
          <>
            <AdminHeader title="Search insights" session={session} section="search-insights" />
            <p className="mb-4 text-sm text-kb-muted">Most frequent submitted searches with no results in the last 30 days. Counts are grouped by search term, and each visitor counts once per term per day.</p>
            <p className="mb-4 max-w-3xl text-sm text-kb-muted">
              To make a search find something, add the term to a synonym group with words that already find guides, or
              add it to the search keywords of the guide that answers it.
            </p>
            <div className={adminStyles.directory}>
              {misses.length ? (
                <table className={adminTable.table} aria-label="Searches with no results">
                  <thead className={adminTable.head}>
                    <tr>
                      <th scope="col" className={`${adminTable.column} w-[30%] rounded-ss-xl`}>Search term</th>
                      <th scope="col" className={adminTable.column}>Searches</th>
                      <th scope="col" className={adminTable.column}>Last submitted</th>
                      <th scope="col" className={`${adminTable.column} w-[34%] rounded-se-xl`}>Actions</th>
                    </tr>
                  </thead>
                  <tbody className={adminTable.body}>
                    {misses.map(({ query, count, date }) => (
                      <tr key={query} className={adminTable.row}>
                        <th scope="row" className={adminTable.name}>{query}</th>
                        <td data-label="Searches" className={adminTable.cell}>{count}</td>
                        <td data-label="Last submitted" className={adminTable.cell}>
                          <time dateTime={date}>{shortDate.format(new Date(`${date}T00:00:00Z`))}</time>
                        </td>
                        <td className={adminTable.actions}>
                          <div className={adminTable.actionList}>
                            {/* Only for searches that can be a term: a long question or punctuation
                                alone can't, and the link would open an empty form. */}
                            {linkedSynonymTerm(query) !== null && (
                              <Link href={`/admin/search-synonyms/new?${new URLSearchParams({ term: query })}`} className={rowLink} prefetch={false}>
                                Add as synonym<span className="sr-only">: {query}</span>
                              </Link>
                            )}
                            {/* The Articles list's search, which also matches keywords, to find the
                                guide that answers it. */}
                            <Link href={`/admin?${new URLSearchParams({ q: query })}`} className={rowLink} prefetch={false}>
                              Find a guide to add it as a keyword<span className="sr-only">: {query}</span>
                            </Link>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className={adminStyles.emptyResults}>No searches with zero results have been recorded.</p>
              )}
            </div>
          </>
        );
      }} />
    </AdminPage>
  );
}
