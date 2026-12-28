import { siteDate } from "@/lib/date-format";
import { adminStyles, adminTable } from "./admin-styles";

// When an article was last marked reviewed, and by whom, on the Articles dashboard and in the
// editor's Review schedule card. Upkeep details are for the admin area only: public pages don't
// show them. The reviewer's name, like an article's author and last editor, reaches only
// administrators (the query leaves it out for everyone else), so it shows when it's given.

type LastReview = { reviewedAt: Date | null; reviewerName: string | null };

/** The dashboard row's Last reviewed cell, labelled on phone cards like the other dates. */
export function LastReviewedCell({ reviewedAt, reviewerName, showAttribution }: LastReview & { showAttribution: boolean }) {
  return (
    <td data-label="Last reviewed" data-col="reviewed" className={adminTable.cell}>
      {reviewedAt ? (
        <>
          <time dateTime={reviewedAt.toISOString()}>{siteDate.format(reviewedAt)}</time>
          {showAttribution && <span className={adminStyles.rowDetail}>{reviewerName ?? "Reviewer not recorded"}</span>}
        </>
      ) : (
        <span className={adminStyles.rowDetail}>Not reviewed yet</span>
      )}
    </td>
  );
}

/** "Dec 20, 2026 by Pat Editor", "Dec 20, 2026", or "Not reviewed yet", for a description list. */
export function LastReviewedDetail({ reviewedAt, reviewerName }: LastReview) {
  return (
    <div className="grid gap-0.5">
      <dt className="font-semibold text-kb-heading">Last reviewed</dt>
      <dd className="text-kb-heading wrap-anywhere">
        {reviewedAt ? (
          <>
            <time dateTime={reviewedAt.toISOString()}>{siteDate.format(reviewedAt)}</time>
            {reviewerName && ` by ${reviewerName}`}
          </>
        ) : "Not reviewed yet"}
      </dd>
    </div>
  );
}
