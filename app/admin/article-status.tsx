import { Chip } from "@heroui/react";
import { ExclamationTriangleIcon } from "@heroicons/react/16/solid";
import { isReviewDue, type ReviewDueState } from "@/lib/admin/review-due";

/**
 * The dashboard's Status cell: Published or Draft, plus a warning when the review date has
 * come (the same articles the Due for review filter shows). The chip's text names the state, so
 * its colour is never the only cue.
 */
export default function ArticleStatusChips({ published, reviewState }: { published: boolean; reviewState: ReviewDueState }) {
  return (
    <div className="flex flex-wrap items-start gap-1">
      <Chip color={published ? "success" : "default"} variant="soft" size="sm">
        <Chip.Label>{published ? "Published" : "Draft"}</Chip.Label>
      </Chip>
      {isReviewDue(reviewState) && (
        // HeroUI's soft warning text is 4.2:1 on its tint in light mode; amber-700 (as in
        // ArticleAlert) brings it to 4.5:1. Dark mode keeps HeroUI's colour (8.9:1).
        <Chip color="warning" variant="soft" size="sm" className="text-amber-700 dark:text-warning-soft-foreground">
          <ExclamationTriangleIcon aria-hidden="true" className="size-3" />
          <Chip.Label>{reviewState === "today" ? "Review due today" : "Review overdue"}</Chip.Label>
        </Chip>
      )}
    </div>
  );
}
