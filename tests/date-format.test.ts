import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  dateToWallTime,
  formatCalendarDate,
  formatSiteTime,
  keepUnchangedTime,
  parseCalendarDate,
  shortDate,
  SITE_TIME_ZONE,
  siteDate,
  siteDay,
  wallTimeToDate,
} from "@/lib/date-format";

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

  it("gives the Connecticut calendar day as YYYY-MM-DD, changing at Connecticut's midnight", () => {
    expect(siteDay(new Date("2026-12-24T04:59:59Z"))).toBe("2026-12-23");
    expect(siteDay(new Date("2026-12-24T05:00:00Z"))).toBe("2026-12-24");
    expect(siteDay(new Date("2026-07-02T03:59:59Z"))).toBe("2026-07-01");
    expect(siteDay(new Date("2026-07-02T04:00:00Z"))).toBe("2026-07-02");
  });

  it("uses plain spaces, so a browser whose ICU puts U+202F or U+00A0 before AM renders the same text as the server", () => {
    // format is a getter that returns the bound formatting function; stand in a browser's output.
    const prototype = Intl.DateTimeFormat.prototype;
    const original = Object.getOwnPropertyDescriptor(prototype, "format")!;
    const browserText = ["Dec 24, 2026, 10:00\u202fAM", "Dec\u00a024, 2026, 10:00:05\u202fAM"];
    Object.defineProperty(prototype, "format", { configurable: true, get: () => () => browserText.shift() });
    try {
      expect(formatSiteTime(new Date("2026-12-24T15:00:00Z"))).toBe("Dec 24, 2026, 10:00 AM EST");
      expect(formatSiteTime(new Date("2026-12-24T15:00:05Z"), { seconds: true })).toBe("Dec 24, 2026, 10:00:05 AM EST");
    } finally {
      Object.defineProperty(prototype, "format", original);
    }
    // And with this process's own ICU data.
    expect(formatSiteTime(new Date("2026-12-24T15:00:00Z"))).not.toMatch(/[\u00a0\u202f]/);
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

  it("still changes the calendar day at Connecticut's midnight, not the server's", async () => {
    const utc = await import("@/lib/date-format");
    // 11:30 PM in Connecticut is already the next day in UTC.
    expect(utc.siteDay(new Date("2026-12-24T04:30:00Z"))).toBe("2026-12-23");
    expect(utc.siteDay(new Date("2026-12-24T04:59:59Z"))).toBe("2026-12-23");
    expect(utc.siteDay(new Date("2026-12-24T05:00:00Z"))).toBe("2026-12-24");
    // Under daylight saving time midnight is an hour earlier in UTC.
    expect(utc.siteDay(new Date("2026-07-02T03:59:59Z"))).toBe("2026-07-01");
    expect(utc.siteDay(new Date("2026-07-02T04:00:00Z"))).toBe("2026-07-02");
  });
});

describe("wallTimeToDate and dateToWallTime", () => {
  it("read and write Eastern Time across daylight saving changes", () => {
    expect(wallTimeToDate("2026-12-24T10:00")?.toISOString()).toBe("2026-12-24T15:00:00.000Z");
    expect(wallTimeToDate("2026-07-04T10:00")?.toISOString()).toBe("2026-07-04T14:00:00.000Z");
    // The repeated hour when clocks go back resolves to one of its two instants.
    expect(["2026-11-01T05:30:00.000Z", "2026-11-01T06:30:00.000Z"]).toContain(wallTimeToDate("2026-11-01T01:30")?.toISOString());
    expect(dateToWallTime(new Date("2026-12-24T15:00:00Z"))).toBe("2026-12-24T10:00");
    expect(dateToWallTime(new Date("2026-07-04T14:05:00Z"))).toBe("2026-07-04T10:05");
  });

  it.each(["", "2026-12-24", "2026-12-24 10:00", "2026-02-30T10:00", "2026-13-01T10:00", "2026-12-24T24:00", "1999-12-24T10:00"])(
    "rejects %j",
    (value) => {
      expect(wallTimeToDate(value)).toBeNull();
    },
  );
});

describe("keepUnchangedTime", () => {
  it("keeps a stored time the form showed unchanged, and takes any other time", () => {
    const stored = new Date("2026-12-24T14:31:27.412Z");
    expect(keepUnchangedTime(stored, new Date("2026-12-24T14:31:00Z"))).toBe(stored);
    expect(keepUnchangedTime(stored, new Date("2026-12-24T14:32:00Z"))).toEqual(new Date("2026-12-24T14:32:00Z"));
  });
});

describe("parseCalendarDate and formatCalendarDate", () => {
  it("reads a real YYYY-MM-DD day as midnight UTC, including a leap day", () => {
    expect(parseCalendarDate("2026-12-23")?.toISOString()).toBe("2026-12-23T00:00:00.000Z");
    expect(parseCalendarDate("2028-02-29")?.toISOString()).toBe("2028-02-29T00:00:00.000Z");
    expect(parseCalendarDate("9999-12-31")?.toISOString()).toBe("9999-12-31T00:00:00.000Z");
  });

  it("takes years before 100 as they are, not as 19xx", () => {
    expect(parseCalendarDate("0050-06-01")?.getUTCFullYear()).toBe(50);
    expect(parseCalendarDate("0001-01-01")?.getUTCFullYear()).toBe(1);
  });

  it.each(["2026-02-31", "2027-02-29", "2026-13-01", "2026-00-10", "2026-04-00", "0000-01-01", "2026-1-01", "2026-12-23T00:00", " 2026-12-23", ""])(
    "refuses %j",
    (value) => {
      expect(parseCalendarDate(value)).toBeNull();
    },
  );

  it("keeps to the years given", () => {
    const bounds = { minYear: 2000, maxYear: 2999 };
    expect(parseCalendarDate("2000-01-01", bounds)).not.toBeNull();
    expect(parseCalendarDate("2999-12-31", bounds)).not.toBeNull();
    expect(parseCalendarDate("1999-12-31", bounds)).toBeNull();
    expect(parseCalendarDate("3000-01-01", bounds)).toBeNull();
  });

  it("formats a day as that date wherever the server is, and leaves anything else as it is", () => {
    expect(formatCalendarDate("2026-12-23")).toBe("Dec 23, 2026");
    expect(formatCalendarDate("2026-01-01")).toBe("Jan 1, 2026");
    expect(formatCalendarDate("2026-02-31")).toBe("2026-02-31");
    expect(formatCalendarDate("soon")).toBe("soon");
  });
});
