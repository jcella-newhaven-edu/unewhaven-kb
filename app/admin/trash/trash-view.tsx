import Link from "next/link";
import { Chip } from "@heroui/react";
import type { TrashedArticle } from "@/lib/admin/trash";
import { formatAlertTime } from "@/lib/site-alerts";
import { TRASH_RETENTION_DAYS, trashDaysLeft, trashDaysLeftLabel, trashPurgeDate } from "@/lib/trash";
import AdminFeedback from "../admin-feedback";
import { adminStyles, adminTable } from "../admin-styles";
import { PurgeArticle, RestoreArticle } from "./trash-controls";

export type TrashNotice = { kind: "restored"; slug: string } | { kind: "purged" } | null;

function Notice({ notice }: { notice: TrashNotice }) {
  if (!notice) return null;
  if (notice.kind === "purged") {
    return <AdminFeedback status="success" className="mb-5 max-w-3xl">Article deleted permanently.</AdminFeedback>;
  }
  return (
    <AdminFeedback status="success" className="mb-5 max-w-3xl">
      Article restored as a draft. Check it, then publish it when it is ready.{" "}
      <Link href={`/admin/articles/${encodeURIComponent(notice.slug)}`} className={adminStyles.backLink} prefetch={false}>
        Open the article
      </Link>
    </AdminFeedback>
  );
}

/** The Trash page's content: trashed articles with Restore and Delete permanently. */
export function TrashView({ articles, now, notice }: { articles: TrashedArticle[]; now: Date; notice: TrashNotice }) {
  return (
    <>
      <Notice notice={notice} />
      <p className="mb-4 max-w-3xl text-sm text-kb-muted">
        Deleted articles stay here, unpublished, for {TRASH_RETENTION_DAYS} days, then they are deleted permanently. Restoring
        an article brings it back as a draft with its history, working draft, old URLs and topics, even if it was published,
        so it can be checked before it is published again. Only administrators can see the trash.
      </p>
      <div className={adminStyles.directory}>
        {articles.length ? (
          <table className={adminTable.table} aria-label="Articles in the trash">
            <thead className={adminTable.head}>
              <tr>
                <th scope="col" className={`${adminTable.column} w-[30%]`}>Article</th>
                <th scope="col" className={adminTable.column}>Deleted by</th>
                <th scope="col" className={adminTable.column}>Moved to trash</th>
                <th scope="col" className={adminTable.column}>Was published</th>
                <th scope="col" className={adminTable.column}>Deleted permanently in</th>
                <th scope="col" className={`${adminTable.column} w-48`}>Actions</th>
              </tr>
            </thead>
            <tbody className={adminTable.body}>
              {articles.map((article) => {
                const daysLeft = trashDaysLeft(article.deletedAt, now);
                const target = { slug: article.slug, title: article.title, deletedToken: article.deletedToken };
                return (
                  <tr key={article.slug} className={adminTable.row}>
                    <th scope="row" className={adminTable.name}>
                      <div className="grid gap-[0.2rem]">
                        <span className="text-[0.9375rem] font-semibold text-kb-heading">{article.title}</span>
                        <span className={adminStyles.rowDetail}>/articles/{article.slug}</span>
                        <span className={adminStyles.rowDetail}>{article.topicTitle}</span>
                      </div>
                    </th>
                    <td data-label="Deleted by" className={adminTable.cell}>
                      {article.deletedByName ?? <span className={adminStyles.rowDetail}>Not recorded</span>}
                    </td>
                    <td data-label="Moved to trash" className={adminTable.cell}>
                      <time dateTime={article.deletedAt.toISOString()}>{formatAlertTime(article.deletedAt)}</time>
                    </td>
                    <td data-label="Was published" className={adminTable.cell}>
                      <Chip color={article.wasPublished ? "success" : "default"} variant="soft" size="sm">
                        <Chip.Label>{article.wasPublished ? "Yes" : "No"}</Chip.Label>
                      </Chip>
                    </td>
                    <td data-label="Deleted permanently in" className={adminTable.cell}>
                      {trashDaysLeftLabel(daysLeft)}
                      <span className={adminStyles.rowDetail}>
                        <time dateTime={trashPurgeDate(article.deletedAt).toISOString()}>{formatAlertTime(trashPurgeDate(article.deletedAt))}</time>
                      </span>
                    </td>
                    <td data-label="Actions" className={adminTable.cell}>
                      <div className="flex flex-wrap items-start gap-1">
                        <RestoreArticle {...target} />
                        <PurgeArticle {...target} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p className={adminStyles.emptyResults}>The trash is empty.</p>
        )}
      </div>
    </>
  );
}
