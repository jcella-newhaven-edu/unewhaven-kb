import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { formatSiteTime, shortDate, SITE_TIME_ZONE, siteDate } from "@/lib/date-format";

// The tests run with TZ=America/New_York, which is also the site's zone, so each case names a
// moment in UTC and checks the Connecticut text, and the formatters must name their zone
// themselves rather than lean on the process's.
describe("admin date formatting", () => {
  it("shows admin times in Connecticut time with the zone", () => {
    expect(SITE_TIME_ZONE).toBe("America/New_York");
    expect(formatSiteTime(new Date("2026-12-24T15:00:00Z"))).toBe("Dec 24, 2026, 10:00 AM EST");
    expect(formatSiteTime(new Date("2026-07-01T16:00:00Z"))).toBe("Jul 1, 2026, 12:00 PM EDT");
    expect(formatSiteTime(new Date("2026-12-01T15:30:05Z"), { seconds: true })).toBe("Dec 1, 2026, 10:30:05 AM EST");
  });

  it("puts a moment just after midnight UTC on the previous day in Connecticut", () => {
    const lateEvening = new Date("2026-12-24T03:30:00Z");
    expect(siteDate.format(lateEvening)).toBe("Dec 23, 2026");
    expect(formatSiteTime(lateEvening)).toBe("Dec 23, 2026, 10:30 PM EST");
  });

  it("keeps calendar dates stored without a time on their own day", () => {
    expect(shortDate.format(new Date("2026-12-24"))).toBe("Dec 24, 2026");
    expect(shortDate.format(new Date("2028-02-29T00:00:00Z"))).toBe("Feb 29, 2028");
  });

  it("names its zone instead of using the process's", () => {
    expect(siteDate.resolvedOptions().timeZone).toBe("America/New_York");
    expect(shortDate.resolvedOptions().timeZone).toBe("UTC");
  });
});

// Production containers run in UTC, so build the formatters again under TZ=UTC and check that
// they still give Connecticut time on both sides of the daylight-saving changes.
describe("admin date formatting on a server running in UTC", () => {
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
    expect(new Date("2026-12-24T15:00:00Z").getHours()).toBe(15);
  });

  it("still shows Connecticut time with its zone", async () => {
    const utc = await import("@/lib/date-format");
    expect(utc.formatSiteTime(new Date("2026-12-24T15:00:00Z"))).toBe("Dec 24, 2026, 10:00 AM EST");
    expect(utc.formatSiteTime(new Date("2026-12-01T15:30:05Z"), { seconds: true })).toBe("Dec 1, 2026, 10:30:05 AM EST");
    expect(utc.formatSiteTime(new Date("2026-03-08T06:59:00Z"))).toBe("Mar 8, 2026, 1:59 AM EST");
    expect(utc.formatSiteTime(new Date("2026-03-08T07:00:00Z"))).toBe("Mar 8, 2026, 3:00 AM EDT");
    expect(utc.formatSiteTime(new Date("2026-11-01T05:30:00Z"))).toBe("Nov 1, 2026, 1:30 AM EDT");
    expect(utc.formatSiteTime(new Date("2026-11-01T06:30:00Z"))).toBe("Nov 1, 2026, 1:30 AM EST");
    expect(utc.siteDate.format(new Date("2026-12-24T03:30:00Z"))).toBe("Dec 23, 2026");
    expect(utc.shortDate.format(new Date("2026-12-24"))).toBe("Dec 24, 2026");
  });
});
