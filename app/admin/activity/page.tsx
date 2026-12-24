import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { parseActivityFilters } from "@/lib/audit-events";
import { listActivity } from "@/lib/data/audit-log";
import { AdminGate, AdminHeader, AdminPage } from "../shell";
import { ActivityView } from "./activity-view";

export const metadata: Metadata = { title: "Activity" };

type ActivitySearch = Record<string, string | string[] | undefined>;

export default function AdminActivity({ searchParams }: { searchParams: Promise<ActivitySearch> }) {
  return (
    <AdminPage>
      <AdminGate render={async (session) => {
        // Administrators only; listActivity() checks again.
        if (session.role !== "admin") redirect("/admin");
        const filters = parseActivityFilters(await searchParams);
        const { events, hasMore, people } = await listActivity(filters);

        return (
          <>
            <AdminHeader title="Activity" session={session} section="activity" />
            <ActivityView filters={filters} events={events} hasMore={hasMore} people={people} />
          </>
        );
      }} />
    </AdminPage>
  );
}
