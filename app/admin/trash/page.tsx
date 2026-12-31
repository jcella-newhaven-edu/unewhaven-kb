import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { listTrashedArticles } from "@/lib/admin/trash";
import { isArticleSlug } from "@/lib/admin/validation";
import { ClearNoticeQuery } from "../clear-notice-query";
import { AdminGate, AdminHeader, AdminPage } from "../shell";
import { readTableViewCookie } from "../table-view-server";
import { trashView } from "../table-views";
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
      <AdminGate section="trash" render={async (session) => {
        // Administrators only; listTrashedArticles() and the actions check again.
        if (session.role !== "admin") redirect("/admin");
        const [articles, query, columnView] = await Promise.all([listTrashedArticles(), searchParams, readTableViewCookie(trashView)]);

        return (
          <>
            <AdminHeader title="Trash" />
            <TrashView articles={articles} now={new Date()} notice={noticeFor(query)} columnView={columnView} />
            <ClearNoticeQuery names={["restored", "purged"]} />
          </>
        );
      }} />
    </AdminPage>
  );
}
