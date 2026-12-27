// Student workers' review requests as the admin pages see them. Shared by server code and client
// components, so it must stay free of server-only imports.

/**
 * A student worker's request to publish the draft or working draft: awaiting review, or returned
 * with a note. Names are shown to every role, since approvers need to know whose work it is.
 */
export type ReviewRequest = {
  submittedAt: Date;
  submitterName: string | null;
  submittedByMe: boolean;
  /** Changes whenever the request is submitted or returned, so a stale Withdraw or Return is refused. */
  token: string;
  returnedAt: Date | null;
  returnerName: string | null;
  /** The editor shows it; the dashboard list leaves it out. */
  returnNote?: string | null;
};

/** Where a submission stands: awaiting review, returned with a note, or null for none. */
export type SubmissionState = "awaiting" | "returned" | null;

export function submissionState(request: ReviewRequest | null | undefined): SubmissionState {
  if (!request) return null;
  return request.returnedAt ? "returned" : "awaiting";
}

export function isAwaitingReview(article: { reviewRequest: ReviewRequest | null }) {
  return submissionState(article.reviewRequest) === "awaiting";
}
