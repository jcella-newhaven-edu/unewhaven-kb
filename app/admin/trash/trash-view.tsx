import Link from "next/link";
import { Chip } from "@heroui/react";
import { ClockIcon, ExclamationTriangleIcon } from "@heroicons/react/16/solid";
import type { TrashedArticle } from "@/lib/admin/trash";
import { TRASH_RETENTION_DAYS, trashDaysLeft, trashDaysLeftLabel, trashPurgeDate } from "@/lib/trash";
import AdminFeedback from "../admin-feedback";
import { adminStyles, adminTable } from "../admin-styles";
import SiteTime from "../site-time";
import { PurgeArticle, RestoreArticle } from "./trash-controls";

/**
 * Days left as a chip: red with a warning sign at 3 days or fewer, amber with a clock at 7 or fewer.
 * The icons and the number say it too, so it never rests on colour alone.
 */
function DaysLeft({ days }: { days: number }) {
  const urgency = days <= 3 ? "danger" : days <= 7 ? "warning" : "default";
  const Icon = urgency === "danger" ? ExclamationTriangleIcon : urgency === "warning" ? ClockIcon : null;
  return (
    <Chip color={urgency} variant="soft" size="sm" className="whitespace-nowrap">
      {Icon && <Icon aria-hidden="true" className="size-3.5 shrink-0" />}
      <Chip.Label>{trashDaysLeftLabel(days)}</Chip.Label>
    </Chip>
  );
}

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
                <th scope="col" className={adminTable.column}>Deleted permanently in</th>
                <th scope="col" className={`${adminTable.column} w-68`}>Actions</th>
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
                        <span className={adminStyles.rowDetail}>{article.wasPublished ? "Was published" : "Was a draft"}</span>
                      </div>
                    </th>
                    <td data-label="Deleted by" className={adminTable.cell}>
                      {article.deletedByName ?? <span className={adminStyles.rowDetail}>Not recorded</span>}
                    </td>
                    <td data-label="Moved to trash" className={adminTable.cell}>
                      <SiteTime date={article.deletedAt} />
                    </td>
                    <td data-label="Deleted permanently in" className={adminTable.cell}>
                      <DaysLeft days={daysLeft} />
                      <span className={adminStyles.rowDetail}>
                        <SiteTime date={trashPurgeDate(article.deletedAt)} />
                      </span>
                    </td>
                    <td data-label="Actions" className={`${adminTable.cell} max-[52rem]:col-span-full`}>
                      <div className="flex flex-wrap items-start gap-2">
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
