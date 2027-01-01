import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { adminArticleHref } from "@/lib/admin-links";
import { latestArticleEdit, listAdminArticles } from "@/lib/admin/articles";
import { emptyArticleList, listArticles, type ArticleListQuery } from "@/lib/admin/article-list";
import { audienceName } from "@/lib/article-audience";
import { submissionState, type ReviewRequest } from "@/lib/admin/review-request";
import { canPublish } from "@/lib/admin/roles";
import { listArticleFeedback } from "@/lib/data/article-feedback";
import { listArticleViews } from "@/lib/data/article-views";
import { formatCalendarDate, siteDate } from "@/lib/date-format";
import { log } from "@/lib/log";
import { TRASH_RETENTION_DAYS } from "@/lib/trash";
import AdminFeedback from "./admin-feedback";
import { deniedNotice } from "./admin-nav";
import { ClearNoticeQuery } from "./clear-notice-query";
import ArticleEditCells from "./article-edit-cells";
import ArticleFeedbackReport from "./article-feedback-report";
import ArticleStatusChips from "./article-status";
import { ArticleViewsCell } from "./article-views";
import ArticlesToolbar from "./articles-toolbar";
import { AdminCreateLink, AdminGate, AdminHeader, AdminPage } from "./shell";
import { adminStyles, adminTable } from "./admin-styles";
import { ArticleRowActions } from "./article-row-actions";
import { LastReviewedCell } from "./last-reviewed";
import { directionLabel, nextSort, SortHeader } from "./table-sort";
import { ColumnResizeHandle, HiddenSortNote, TableView, TableViewScroll } from "./table-view";
import { readTableViewCookie } from "./table-view-server";
import { articlesView } from "./table-views";

type AdminSearch = ArticleListQuery & {
  error?: string | string[];
  trashed?: string | string[];
  reviewed?: string | string[];
  denied?: string | string[];
};

/** "Submitted for review Dec 27, 2026 by Sam" or "Returned … by Alex", under the article's title. */
function SubmissionDetail({ request }: { request: ReviewRequest }) {
  const date = request.returnedAt ?? request.submittedAt;
  const name = request.returnedAt ? request.returnerName : request.submitterName;
  return (
    <span className={adminStyles.rowDetail}>
      {request.returnedAt ? "Returned " : "Submitted for review "}
      <time dateTime={date.toISOString()}>{siteDate.format(date)}</time>
      {name && ` by ${name}`}
    </span>
  );
}

// The article list matters more than the feedback counts, so a failed feedback query only
// replaces the report with a message.
async function readArticleFeedback() {
  try {
    return await listArticleFeedback();
  } catch (error) {
    unstable_rethrow(error);
    log("error", "Reader feedback could not be loaded.", { error });
    return null;
  }
}

// Like the feedback report: a failed view count query only blanks the Views column.
async function readArticleViews() {
  try {
    return await listArticleViews();
  } catch (error) {
    unstable_rethrow(error);
    log("error", "Article view counts could not be loaded.", { error });
    return null;
  }
}

export default function AdminIndex({ searchParams }: { searchParams: Promise<AdminSearch> }) {
  return (
    <AdminPage>
      <AdminGate
        section="articles"
        searchParams={searchParams}
        render={async (session) => {
          const [query, listed, feedback, views, columnView] = await Promise.all([
            searchParams, listAdminArticles(), readArticleFeedback(), readArticleViews(), readTableViewCookie(articlesView),
          ]);
          const list = listArticles({ articles: listed, views, query, session, now: new Date() });
          const { entries, filters, columns, href } = list;
          const { sort } = filters;
          const showAttribution = session.role === "admin";
          // The columns this person can show or hide: Author is for administrators only.
          const viewColumns = [...columns.map(({ key }) => key), "actions"];
          const approver = canPublish(session.role);
          const empty = entries.length ? null : emptyArticleList(list);
          // Set by a page this role can't open, which sent them here (AdminGate).
          const denied = deniedNotice(query.denied, session.role);

          return (
            <>
              <AdminHeader title="Articles" actions={<AdminCreateLink href="/admin/articles/new" label="New article" />} />
              {denied && <AdminFeedback status="warning" role="status" className="mb-5 max-w-3xl">{denied}</AdminFeedback>}
              {query.trashed === "1" && (
                <AdminFeedback status="success" className="mb-5 max-w-3xl">
                  Article moved to the trash. An administrator can restore it for {TRASH_RETENTION_DAYS} days.{" "}
                  {session.role === "admin" && <Link href="/admin/trash" className={adminStyles.backLink} prefetch={false}>Open Trash</Link>}
                </AdminFeedback>
              )}
              {query.reviewed === "1" && <AdminFeedback status="success" className="mb-5 max-w-3xl">Review recorded.</AdminFeedback>}
              <ClearNoticeQuery names={["trashed", "reviewed", "denied"]} />
              {/* The column view (articlesView) is for the table layout: from 52rem. Phone cards keep
                  their own short set of details, so the Columns button and resize handles hide there. */}
              <TableView config={articlesView} available={viewColumns} initial={columnView} className={adminStyles.directory}>
                <ArticlesToolbar list={list} sessionId={session.id} hasEntries={!!entries.length} />
                {entries.length ? (
                  <>
                    <HiddenSortNote column={sort.key} label={list.sortLabel} direction={directionLabel(sort.direction)} />
                    <TableViewScroll className="rounded-b-xl">
                      <table className={adminTable.table} aria-label="Articles">
                        <thead className={adminTable.head}>
                          <tr>
                            {columns.map((column) => (
                              <SortHeader key={column.key} col={column.key} column={column} active={sort} href={href({ sort: nextSort(column, sort) })}>
                                <ColumnResizeHandle column={column.key} />
                              </SortHeader>
                            ))}
                            <th scope="col" data-col="actions" data-pinned="" className={adminTable.column}>Actions</th>
                          </tr>
                        </thead>
                        <tbody className={adminTable.body}>
                          {entries.map((article) => {
                            const href = adminArticleHref(article.slug);
                            const { edited, editorName, editorId } = latestArticleEdit(article);
                            return (
                              <tr key={article.slug} className={adminTable.row}>
                                <th scope="row" data-col="title" className={adminTable.name}>
                                  <div className="grid gap-1">
                                    <Link href={href} className={adminStyles.rowLink} prefetch={false}>
                                      {article.title}
                                    </Link>
                                    <span className={adminStyles.rowDetail}>
                                      {article.topics.length ? article.topics.map(({ title }) => title).join(" · ") : article.topicTitle}
                                    </span>
                                    {/* The live article's, which readers see; a working draft may change it. */}
                                    {article.audience !== "everyone" && (
                                      <span className={adminStyles.rowDetail}>Audience: {audienceName(article.audience)}</span>
                                    )}
                                    {article.workingDraftUpdated && <span className={adminStyles.rowDetail}>Working draft</span>}
                                    {article.reviewRequest && <SubmissionDetail request={article.reviewRequest} />}
                                    {article.ownerName && <span className={adminStyles.rowDetail}>Owner {article.ownerName}</span>}
                                    {article.reviewDueOn && (
                                      <span className={adminStyles.rowDetail}>
                                        {article.reviewDue ? "Review due " : "Review on "}
                                        <time dateTime={article.reviewDueOn}>{formatCalendarDate(article.reviewDueOn)}</time>
                                      </span>
                                    )}
                                  </div>
                                </th>
                                <td data-col="status" className={adminTable.plainCell}>
                                  <ArticleStatusChips
                                    published={article.published}
                                    reviewState={article.reviewState}
                                    submission={submissionState(article.reviewRequest)}
                                  />
                                </td>
                                <ArticleEditCells
                                  authorName={article.authorName}
                                  authorId={article.authorId}
                                  publishedAt={article.publishedAt}
                                  edited={edited}
                                  editorName={editorName}
                                  editorId={editorId}
                                  showAttribution={showAttribution}
                                  sortedByPublished={sort.key === "published"}
                                />
                                <LastReviewedCell
                                  reviewedAt={article.lastReviewedAt}
                                  reviewerName={article.lastReviewerName}
                                  showAttribution={showAttribution}
                                />
                                <ArticleViewsCell views={article.views} />
                                <td data-col="actions" data-pinned="" className={adminTable.actions}>
                                  <ArticleRowActions
                                    slug={article.slug}
                                    title={article.title}
                                    sourceTitle={article.workingDraftTitle ?? article.title}
                                    published={article.published}
                                    updatedToken={article.updatedToken}
                                    reviewToken={article.reviewToken}
                                    draftToken={article.workingDraftToken ?? ""}
                                    returnQuery={list.returnQuery}
                                    canReview={approver}
                                    canTrash={showAttribution}
                                  />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </TableViewScroll>
                  </>
                ) : (
                  <div className={adminStyles.emptyResults}>
                    <p>{empty?.message}</p>
                    {empty?.actions.map(({ label, href: actionHref }) => (
                      <Link key={label} className={adminStyles.textAction} href={actionHref} prefetch={false}>{label}</Link>
                    ))}
                  </div>
                )}
              </TableView>
              <ArticleFeedbackReport feedback={feedback} views={views} />
            </>
          );
        }}
      />
    </AdminPage>
  );
}
