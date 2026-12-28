import { VIEW_TREND_DAYS, type ArticleViewCounts } from "@/lib/data/article-views";
import { adminStyles, adminTable } from "./admin-styles";

// Anonymous view counts on the admin dashboard. They are for the admin area only: public pages
// show no counts and no popular list.

const count = new Intl.NumberFormat("en-US");

/**
 * The dashboard row's Views (30 days) cell: the count, with the last VIEW_TREND_DAYS days under it
 * as a short trend. `views` is null when the counts couldn't be loaded.
 */
export function ArticleViewsCell({ views }: { views: ArticleViewCounts | null }) {
  return (
    <td data-label="Views (30 days)" data-col="views" className={adminTable.cell}>
      {views ? (
        <>
          <span className="tabular-nums">{count.format(views.total)}</span>
          <span className={`${adminStyles.rowDetail} tabular-nums`}>Last {VIEW_TREND_DAYS} days: {count.format(views.recent)}</span>
        </>
      ) : (
        <span className={adminStyles.rowDetail}>Not available</span>
      )}
    </td>
  );
}

/** A 30-day count for the reader feedback tables, or "Not available" when the counts couldn't be loaded. */
export function ViewCount({ views }: { views: ArticleViewCounts | null }) {
  return views
    ? <span className="tabular-nums">{count.format(views.total)}</span>
    : <span className={adminStyles.rowDetail}>Not available</span>;
}
