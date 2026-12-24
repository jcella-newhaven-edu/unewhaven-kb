// "Was this article helpful?" choices, shared by the public widget, its server action and the
// admin report. A "No" can carry one of these fixed reasons; there is deliberately no free text,
// so visitors can't paste passwords or student details into it.

export const feedbackReasons = [
  { id: "outdated", label: "The information is out of date" },
  { id: "steps_failed", label: "The steps didn’t work" },
  { id: "hard_to_follow", label: "It was hard to follow" },
  { id: "not_what_i_needed", label: "It wasn’t what I needed" },
] as const;

export type FeedbackReason = (typeof feedbackReasons)[number]["id"];

export function isFeedbackReason(value: unknown): value is FeedbackReason {
  return feedbackReasons.some(({ id }) => id === value);
}

/** What the widget sends. `reason` is only allowed with a "No". */
export type ArticleFeedbackInput = { slug: string; helpful: boolean; reason?: FeedbackReason | null };

/**
 * - "recorded": thanks shown.
 * - "duplicate": this visitor already answered for this article today.
 * - "error": the answer couldn't be recorded; the visitor can try again.
 */
export type ArticleFeedbackResult = { status: "recorded" | "duplicate" | "error" };
