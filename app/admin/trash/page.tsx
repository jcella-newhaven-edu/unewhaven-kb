import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { listTrashedArticles } from "@/lib/admin/trash";
import { isArticleSlug } from "@/lib/admin/validation";
import { ClearNoticeQuery } from "../clear-notice-query";
import { AdminGate, AdminHeader, AdminPage } from "../shell";
import { TrashView, type TrashNotice } from "./trash-view";

export const metadata: Metadata = { title: "Trash" };

type TrashSearch = { restored?: string | string[]; purged?: string | string[] };

function noticeFor({ restored, purged }: TrashSearch): TrashNotice {
  if (typeof restored === "string" && isArticleSlug(restored)) return { kind: "restored", slug: restored };
  return purged === "1" ? { kind: "purged" } : null;
}

export default function AdminTrash({ searchParams }: { searchParams: Promise<TrashSearch> }) {
  return (
    <AdminPage>
      <AdminGate render={async (session) => {
        // Administrators only; listTrashedArticles() and the actions check again.
        if (session.role !== "admin") redirect("/admin");
        const [articles, query] = await Promise.all([listTrashedArticles(), searchParams]);

        return (
          <>
            <AdminHeader title="Trash" session={session} section="trash" />
            <TrashView articles={articles} now={new Date()} notice={noticeFor(query)} />
            <ClearNoticeQuery names={["restored", "purged"]} />
          </>
        );
      }} />
    </AdminPage>
  );
}
