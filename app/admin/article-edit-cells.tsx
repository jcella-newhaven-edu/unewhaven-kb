import { siteDate } from "@/lib/date-format";
import { adminStyles, adminTable } from "./admin-styles";

/**
 * The dashboard row's Author, First published and Last edited cells. Author and the editor's
 * name show only to administrators (showAttribution).
 *
 * Phone cards keep these short. First published shows only while the list is sorted by it. When
 * the author also made the last edit, the Author cell is left out and the Last edited cell says
 * so, so it sits beside the status chips instead of on a row of its own. "The same person" means
 * the same account, not the same display name. data-col names each cell's column for the table's
 * column view (table-views.ts).
 */
export default function ArticleEditCells({
  authorName,
  authorId,
  publishedAt,
  edited,
  editorName,
  editorId,
  showAttribution,
  sortedByPublished,
}: {
  authorName: string | null;
  authorId: string | null;
  publishedAt: Date | null;
  edited: Date;
  editorName: string | null;
  editorId: string | null;
  showAttribution: boolean;
  sortedByPublished: boolean;
}) {
  const authorIsEditor = showAttribution && !!authorName && !!authorId && authorId === editorId;
  return (
    <>
      {showAttribution && (
        <td data-label="Author" data-col="author" className={`${adminTable.cell} ${authorIsEditor ? adminTable.phoneHidden : ""}`}>
          {authorName ?? <span className={adminStyles.rowDetail}>Not recorded</span>}
        </td>
      )}
      <td data-label="First published" data-col="published" className={`${adminTable.cell} ${sortedByPublished ? "" : adminTable.phoneHidden}`}>
        {publishedAt
          ? <time dateTime={publishedAt.toISOString()}>{siteDate.format(publishedAt)}</time>
          : <span className={adminStyles.rowDetail}>Not recorded</span>}
      </td>
      <td data-label={authorIsEditor ? "Last edited by author" : "Last edited"} data-col="updated" className={adminTable.cell}>
        <time dateTime={edited.toISOString()}>{siteDate.format(edited)}</time>
        {showAttribution && <span className={adminStyles.rowDetail}>{editorName ?? "Editor not recorded"}</span>}
      </td>
    </>
  );
}
