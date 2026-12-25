import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { isReviewDue, reviewDueState } from "@/lib/admin/review-due";

// Midnight in Connecticut on Dec 24, 2026 (EST) is 05:00 UTC.
const lastSecondOfDec23 = new Date("2026-12-24T04:59:59Z");
const firstSecondOfDec24 = new Date("2026-12-24T05:00:00Z");

describe("reviewDueState", () => {
  it("has no state without a due date", () => {
    expect(reviewDueState(null, firstSecondOfDec24)).toBeNull();
    expect(isReviewDue(null)).toBe(false);
  });

  it("compares Connecticut calendar days on both sides of midnight", () => {
    expect(reviewDueState("2026-12-24", lastSecondOfDec23)).toBe("upcoming");
    expect(reviewDueState("2026-12-24", firstSecondOfDec24)).toBe("today");
    expect(reviewDueState("2026-12-23", lastSecondOfDec23)).toBe("today");
    expect(reviewDueState("2026-12-23", firstSecondOfDec24)).toBe("overdue");
  });

  it("counts a review as due on its day and after, as the Due for review filter does", () => {
    expect(isReviewDue("overdue")).toBe(true);
    expect(isReviewDue("today")).toBe(true);
    expect(isReviewDue("upcoming")).toBe(false);
  });
});

// Production servers run in UTC, where the UTC date has already moved on at 7 PM in Connecticut.
describe("reviewDueState on a server running in UTC", () => {
  const originalTz = process.env.TZ;

  beforeAll(() => {
    process.env.TZ = "UTC";
    vi.resetModules();
  });

  afterAll(() => {
    process.env.TZ = originalTz;
    vi.resetModules();
  });

  it("is really running in UTC for this block", () => {
    expect(new Intl.DateTimeFormat().resolvedOptions().timeZone).toMatch(/^(UTC|Etc\/UTC)$/);
  });

  it("still changes day at Connecticut's midnight", async () => {
    const utc = await import("@/lib/admin/review-due");
    // 9 PM on Dec 23 in Connecticut, Dec 24 in UTC: a review due Dec 24 isn't due yet.
    expect(utc.reviewDueState("2026-12-24", new Date("2026-12-24T02:00:00Z"))).toBe("upcoming");
    expect(utc.reviewDueState("2026-12-23", new Date("2026-12-24T02:00:00Z"))).toBe("today");
    expect(utc.reviewDueState("2026-12-24", lastSecondOfDec23)).toBe("upcoming");
    expect(utc.reviewDueState("2026-12-24", firstSecondOfDec24)).toBe("today");
    expect(utc.reviewDueState("2026-12-23", firstSecondOfDec24)).toBe("overdue");
    // Summer: midnight EDT is 04:00 UTC.
    expect(utc.reviewDueState("2026-07-01", new Date("2026-07-02T03:59:59Z"))).toBe("today");
    expect(utc.reviewDueState("2026-07-01", new Date("2026-07-02T04:00:00Z"))).toBe("overdue");
  });
});
