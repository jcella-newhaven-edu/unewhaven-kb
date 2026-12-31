import Link from "next/link";
import { Chip } from "@heroui/react";
import { ClockIcon, ExclamationTriangleIcon } from "@heroicons/react/16/solid";
import { adminArticleHref } from "@/lib/admin-links";
import type { TrashedArticle } from "@/lib/admin/trash";
import { TRASH_RETENTION_DAYS, trashDaysLeft, trashDaysLeftLabel, trashPurgeDate } from "@/lib/trash";
import AdminFeedback from "../admin-feedback";
import { adminStyles, adminTable } from "../admin-styles";
import SiteTime from "../site-time";
import { ColumnResizeHandle, TableView, TableViewMenu, TableViewScroll } from "../table-view";
import { trashView } from "../table-views";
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
      <Link href={adminArticleHref(notice.slug)} className={adminStyles.backLink} prefetch={false}>
        Open the article
      </Link>
    </AdminFeedback>
  );
}

const trashColumns = trashView.columns.map(({ id }) => id);

/**
 * The Trash page's content: trashed articles with Restore and Delete permanently. Its columns can
 * be resized (trashView); `columnView` is the view's cookie value.
 */
export function TrashView({ articles, now, notice, columnView = "" }: { articles: TrashedArticle[]; now: Date; notice: TrashNotice; columnView?: string }) {
  const intro = (
    <p className="max-w-3xl text-sm text-kb-muted">
      Deleted articles stay here, unpublished, for {TRASH_RETENTION_DAYS} days, then they are deleted permanently. Restoring
      an article brings it back as a draft with its history, working draft, old URLs and topics, even if it was published,
      so it can be checked before it is published again. Only administrators can see the trash.
    </p>
  );
  if (!articles.length) {
    return (
      <>
        <Notice notice={notice} />
        <div className="mb-4">{intro}</div>
        <div className={adminStyles.directory}>
          <p className={adminStyles.emptyResults}>The trash is empty.</p>
        </div>
      </>
    );
  }
  return (
    <>
      <Notice notice={notice} />
      <TableView config={trashView} available={trashColumns} initial={columnView}>
        {/* Column widths sits at the end of the intro's line, as Columns does in the Articles list's
            toolbar, rather than on a band of its own over the table. Only the table layout has widths. */}
        <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          {intro}
          <div className="max-table:hidden">
            <TableViewMenu />
          </div>
        </div>
        <div className={adminStyles.directory}>
          <TableViewScroll className="rounded-xl">
            <table className={adminTable.table} aria-label="Articles in the trash">
              <thead className={adminTable.head}>
                <tr>
                  <th scope="col" data-col="title" className={adminTable.column}>Article</th>
                  <th scope="col" data-col="deletedby" aria-label="Deleted by" className={`${adminTable.column} relative`}>Deleted by<ColumnResizeHandle column="deletedby" /></th>
                  <th scope="col" data-col="deletedat" aria-label="Moved to trash" className={`${adminTable.column} relative`}>Moved to trash<ColumnResizeHandle column="deletedat" /></th>
                  <th scope="col" data-col="purge" aria-label="Deleted permanently in" className={`${adminTable.column} relative`}>Deleted permanently in<ColumnResizeHandle column="purge" /></th>
                  <th scope="col" data-col="actions" data-pinned="" className={adminTable.column}>Actions</th>
                </tr>
              </thead>
              <tbody className={adminTable.body}>
                {articles.map((article) => {
                  const daysLeft = trashDaysLeft(article.deletedAt, now);
                  const target = { slug: article.slug, title: article.title, deletedToken: article.deletedToken };
                  return (
                    <tr key={article.slug} className={adminTable.row}>
                      <th scope="row" data-col="title" className={adminTable.name}>
                        <div className="grid gap-1">
                          <span className="text-md font-semibold text-kb-heading">{article.title}</span>
                          <span className={adminStyles.rowDetail}>/articles/{article.slug}</span>
                          <span className={adminStyles.rowDetail}>{article.topicTitle}</span>
                          <span className={adminStyles.rowDetail}>{article.wasPublished ? "Was published" : "Was a draft"}</span>
                        </div>
                      </th>
                      <td data-label="Deleted by" data-col="deletedby" className={adminTable.cell}>
                        {article.deletedByName ?? <span className={adminStyles.rowDetail}>Not recorded</span>}
                      </td>
                      <td data-label="Moved to trash" data-col="deletedat" className={adminTable.cell}>
                        <SiteTime date={article.deletedAt} />
                      </td>
                      <td data-label="Deleted permanently in" data-col="purge" className={adminTable.cell}>
                        <DaysLeft days={daysLeft} />
                        <span className={adminStyles.rowDetail}>
                          <SiteTime date={trashPurgeDate(article.deletedAt)} />
                        </span>
                      </td>
                      <td data-col="actions" data-pinned="" className={adminTable.actions}>
                        <div className={adminTable.actionList}>
                          <RestoreArticle {...target} />
                          <PurgeArticle {...target} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableViewScroll>
        </div>
      </TableView>
    </>
  );
}
