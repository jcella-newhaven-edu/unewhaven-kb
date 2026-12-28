import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PlusIcon } from "@heroicons/react/24/outline";
import { listManagedGettingStartedGroups } from "@/lib/admin/getting-started";
import { canPublish } from "@/lib/admin/roles";
import { GETTING_STARTED_GROUPS_MAX, gettingStartedHref } from "@/lib/getting-started";
import { adminStyles } from "../admin-styles";
import { ClearNoticeQuery } from "../clear-notice-query";
import { AdminGate, AdminHeader, AdminPage } from "../shell";
import GroupList from "./group-list";

export const metadata: Metadata = { title: "Getting started" };

const savedMessages: Record<string, string> = {
  created: "Group added.",
  updated: "Group saved.",
  deleted: "Group deleted.",
};

/** The suggested next group, offered while there is no page on this site yet. */
const SUGGESTED_TITLE = "Faculty and staff";

export default function AdminGettingStarted({ searchParams }: { searchParams: Promise<{ saved?: string | string[] }> }) {
  return (
    <AdminPage>
      <AdminGate render={async (session) => {
        if (!canPublish(session.role)) redirect("/admin");
        const [groups, query] = await Promise.all([listManagedGettingStartedGroups(), searchParams]);
        const saved = typeof query.saved === "string" ? savedMessages[query.saved] : undefined;
        const full = groups.length >= GETTING_STARTED_GROUPS_MAX;
        const hasPage = groups.some((group) => group.externalUrl === null);

        return (
          <>
            <AdminHeader
              title="Getting started"
              session={session}
              section="getting-started"
              actions={full ? undefined : (
                <Link href="/admin/getting-started/new" className={adminStyles.primaryLink} prefetch={false}>
                  <PlusIcon aria-hidden="true" />
                  New group
                </Link>
              )}
            />
            {saved && <p className={adminStyles.notice} role="status">{saved}</p>}
            <ClearNoticeQuery names={["saved"]} />
            <div className="mb-4 grid max-w-3xl gap-2 text-sm text-kb-muted">
              <p>
                Each group is a card on the public{" "}
                <Link href={gettingStartedHref()} className={adminStyles.backLink} prefetch={false}>Getting started</Link>
                {" "}page, in this order. A group is either a page on this site with a short intro and the guides you
                choose, in order, or a link to a page that already exists on another site.
              </p>
              <p>Only published groups are shown, and a page only while at least one of its guides is published.</p>
            </div>
            {!hasPage && !full && (
              <div className="mb-4 grid max-w-3xl justify-items-start gap-2.5 rounded-xl border border-kb-line bg-kb-panel px-4 py-3.5 text-sm text-kb-muted">
                <p>
                  <strong className="font-semibold text-kb-heading">No group has its own page yet.</strong>{" "}
                  Add one for people who don’t have a getting started page elsewhere, such as new faculty and staff:
                  choose the guides they need first and write a short intro.
                </p>
                <Link
                  href={`/admin/getting-started/new?${new URLSearchParams({ title: SUGGESTED_TITLE })}`}
                  className={`${adminStyles.backLink} inline-flex items-center max-[52rem]:min-h-11`}
                  prefetch={false}
                >
                  New group: {SUGGESTED_TITLE}
                </Link>
              </div>
            )}
            {full && (
              <p className={adminStyles.notice} role="status">
                There are {GETTING_STARTED_GROUPS_MAX} groups, the most allowed. Delete one to add another.
              </p>
            )}
            <GroupList
              groups={groups.map(({ id, slug, title, externalUrl, published, guideSlugs, publishedGuideCount }) => (
                { id, slug, title, externalUrl, published, guideSlugs, publishedGuideCount }
              ))}
              canDelete={session.role === "admin"}
            />
          </>
        );
      }} />
    </AdminPage>
  );
}
