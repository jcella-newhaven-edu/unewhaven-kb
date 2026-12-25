import { siteDay } from "@/lib/date-format";

export type ReviewDueState = "overdue" | "today" | "upcoming" | null;

/**
 * Where an article's review due date stands on the Connecticut day `now` falls on: "overdue" once
 * that day has passed, "today" on the day itself, "upcoming" before it, or null without a date.
 */
export function reviewDueState(dueOn: string | null, now: Date): ReviewDueState {
  if (!dueOn) return null;
  const today = siteDay(now);
  // Both are YYYY-MM-DD, so they compare as text.
  return dueOn < today ? "overdue" : dueOn === today ? "today" : "upcoming";
}

/** The dashboard's Due for review filter and its warning chip both use this rule. */
export function isReviewDue(state: ReviewDueState) {
  return state === "overdue" || state === "today";
}
