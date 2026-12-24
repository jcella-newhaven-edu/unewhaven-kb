import { describe, expect, it } from "vitest";
import { TRASH_RETENTION_DAYS, topicUsedByTrash, trashDaysLeft, trashDaysLeftLabel, trashPurgeDate } from "@/lib/trash";

describe("trash retention", () => {
  const deletedAt = new Date("2026-12-01T12:00:00Z");

  it("removes an article for good 30 days after it was trashed", () => {
    expect(TRASH_RETENTION_DAYS).toBe(30);
    expect(trashPurgeDate(deletedAt).toISOString()).toBe("2026-12-31T12:00:00.000Z");
  });

  it("counts whole days left, rounding up, and never below zero", () => {
    expect(trashDaysLeft(deletedAt, deletedAt)).toBe(30);
    expect(trashDaysLeft(deletedAt, new Date("2026-12-01T12:00:01Z"))).toBe(30);
    expect(trashDaysLeft(deletedAt, new Date("2026-12-30T12:00:00Z"))).toBe(1);
    expect(trashDaysLeft(deletedAt, new Date("2026-12-31T11:59:59Z"))).toBe(1);
    expect(trashDaysLeft(deletedAt, new Date("2026-12-31T12:00:00Z"))).toBe(0);
    expect(trashDaysLeft(deletedAt, new Date("2027-02-01T00:00:00Z"))).toBe(0);
  });

  it("labels the days left", () => {
    expect([0, 1, 2, 30].map(trashDaysLeftLabel)).toEqual(["Today", "1 day", "2 days", "30 days"]);
  });

  it("explains why a topic used by trashed articles can't be deleted", () => {
    expect(topicUsedByTrash(1)).toBe("1 article in the trash still uses this topic. Restore it or delete it permanently first.");
    expect(topicUsedByTrash(1200)).toBe("1,200 articles in the trash still use this topic. Restore them or delete them permanently first.");
  });
});
