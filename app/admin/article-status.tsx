import { Chip } from "@heroui/react";
import { ArrowUturnLeftIcon, ClockIcon, ExclamationTriangleIcon } from "@heroicons/react/16/solid";
import { isReviewDue, type ReviewDueState } from "@/lib/admin/review-due";
import type { SubmissionState } from "@/lib/admin/review-request";

/**
 * The dashboard's Status cell: Published or Draft, whether changes await review or were returned,
 * and a warning when the review date has come (the same articles the Due for review filter shows).
 * The chip's text names the state, so its colour is never the only cue. Each chip stays on one line
 * (the Status column is wide enough for the longest), and a second chip goes under the first.
 * Awaiting review is blue in both themes (globals.css), not the dark theme's gold accent, so it
 * doesn't look like the amber Review overdue warning.
 */
export default function ArticleStatusChips({ published, reviewState, submission = null }: {
  published: boolean;
  reviewState: ReviewDueState;
  submission?: SubmissionState;
}) {
  return (
    <div className="flex flex-wrap items-start gap-1">
      <Chip color={published ? "success" : "default"} variant="soft" size="sm" className="whitespace-nowrap">
        <Chip.Label>{published ? "Published" : "Draft"}</Chip.Label>
      </Chip>
      {submission === "awaiting" && (
        <Chip color="accent" variant="soft" size="sm" className="whitespace-nowrap">
          <ClockIcon aria-hidden="true" className="size-3" />
          <Chip.Label>Awaiting review</Chip.Label>
        </Chip>
      )}
      {submission === "returned" && (
        <Chip color="default" variant="soft" size="sm" className="whitespace-nowrap">
          <ArrowUturnLeftIcon aria-hidden="true" className="size-3" />
          <Chip.Label>Returned with a note</Chip.Label>
        </Chip>
      )}
      {isReviewDue(reviewState) && (
        // The soft warning text is the theme's (--warning-soft-foreground in globals.css), 5.3:1 on
        // its tint in light mode and 8.9:1 in dark, as on the alerts and trash pages.
        <Chip color="warning" variant="soft" size="sm" className="whitespace-nowrap">
          <ExclamationTriangleIcon aria-hidden="true" className="size-3" />
          <Chip.Label>{reviewState === "today" ? "Review due today" : "Review overdue"}</Chip.Label>
        </Chip>
      )}
    </div>
  );
}
