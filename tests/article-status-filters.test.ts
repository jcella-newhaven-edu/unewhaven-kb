import { describe, expect, it } from "vitest";
import { articleStatuses, matchesStatus, statusCounts } from "@/app/admin/article-status-filters";
import type { ReviewRequest } from "@/lib/admin/review-request";

const submitted: ReviewRequest = {
  submittedAt: new Date("2026-12-02T15:00:00Z"),
  submitterName: "Sam Student",
  submittedByMe: false,
  token: "2026-12-02T15:00:00.000000Z",
  returnedAt: null,
  returnerName: null,
};
const returned: ReviewRequest = { ...submitted, returnedAt: new Date("2026-12-03T15:00:00Z"), returnerName: "Pat Editor" };

const articles = [
  { published: true, workingDraftUpdated: null, reviewRequest: null },
  { published: true, workingDraftUpdated: new Date(), reviewRequest: submitted },
  { published: false, workingDraftUpdated: null, reviewRequest: submitted },
  { published: false, workingDraftUpdated: null, reviewRequest: returned },
];

describe("the Articles page's status tabs", () => {
  it("has an Awaiting review tab after the others", () => {
    expect(articleStatuses.map(({ label }) => label)).toEqual(["All articles", "Drafts", "Published", "Working drafts", "Awaiting review"]);
  });

  it("counts only submissions still awaiting review, not returned ones", () => {
    expect(statusCounts(articles)).toEqual({ all: 4, draft: 2, published: 2, working: 1, review: 2 });
    expect(articles.map((article) => matchesStatus(article, "review"))).toEqual([false, true, true, false]);
  });
});
