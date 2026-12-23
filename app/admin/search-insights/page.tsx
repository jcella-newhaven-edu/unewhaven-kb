import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { listSearchMisses } from "@/lib/data/search-insights";
import { adminStyles, adminTable } from "../admin-styles";
import { AdminGate, AdminHeader, AdminPage } from "../shell";

export const metadata: Metadata = { title: "Search insights" };

const formatDate = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: "UTC",
});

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
            <div className={adminStyles.directory}>
              {misses.length ? (
                <table className={adminTable.table} aria-label="Searches with no results">
                  <thead className={adminTable.head}>
                    <tr>
                      <th scope="col" className={`${adminTable.column} w-1/2 rounded-ss-xl`}>Search term</th>
                      <th scope="col" className={adminTable.column}>Searches</th>
                      <th scope="col" className={`${adminTable.column} rounded-se-xl`}>Last submitted</th>
                    </tr>
                  </thead>
                  <tbody className={adminTable.body}>
                    {misses.map(({ query, count, date }) => (
                      <tr key={query} className={adminTable.row}>
                        <th scope="row" className={adminTable.name}>{query}</th>
                        <td data-label="Searches" className={adminTable.cell}>{count}</td>
                        <td data-label="Last submitted" className={adminTable.cell}>
                          <time dateTime={date}>{formatDate.format(new Date(`${date}T00:00:00Z`))}</time>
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
