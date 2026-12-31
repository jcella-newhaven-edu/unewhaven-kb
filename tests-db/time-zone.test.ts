import { describe, expect, it } from "vitest";

// vitest.shared.mts pins the zone for both suites, so date code backed by PostgreSQL is also
// tested outside UTC (CI's runners are in UTC).
describe("the PostgreSQL tests' time zone", () => {
  it("is America/New_York, not the host's zone", () => {
    expect(process.env.TZ).toBe("America/New_York");
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe("America/New_York");
    // Eastern Standard Time in January, five hours behind UTC.
    expect(new Date(Date.UTC(2026, 0, 15)).getTimezoneOffset()).toBe(300);
  });
});
