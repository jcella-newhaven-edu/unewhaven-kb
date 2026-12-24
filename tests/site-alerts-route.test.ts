import { notFound } from "next/navigation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getUpcomingSiteAlerts } from "@/lib/data/site-alerts";
import { log } from "@/lib/log";
import type { SiteAlert } from "@/lib/site-alerts";
import { resetThrottledLogs } from "@/lib/throttled-log";

vi.mock("@/lib/data/site-alerts", () => ({ getUpcomingSiteAlerts: vi.fn() }));
vi.mock("@/lib/log", () => ({ log: vi.fn() }));
vi.mock("next/server", () => ({ connection: vi.fn(async () => undefined) }));

const { GET } = await import("@/app/api/site-alerts/route");

const minute = 60_000;

// Rows as the cached query returns them, with fields the banner must never send.
function row(fields: Partial<SiteAlert> & Pick<SiteAlert, "id">) {
  return {
    severity: "info",
    message: `Message ${fields.id}`,
    linkUrl: null,
    linkText: null,
    startsAt: new Date(Date.now() - minute),
    endsAt: new Date(Date.now() + minute),
    createdBy: "admin-account-id",
    createdByName: "Pat Admin",
    ...fields,
  } as SiteAlert;
}

beforeEach(() => {
  vi.mocked(getUpcomingSiteAlerts).mockReset();
  vi.mocked(log).mockReset();
  resetThrottledLogs();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("GET /api/site-alerts", () => {
  it("returns only the alerts showing now, most severe first, at most three, with the banner's fields", async () => {
    vi.mocked(getUpcomingSiteAlerts).mockResolvedValue({ ok: true, alerts: [
      row({ id: "notice", message: "Maintenance tonight." }),
      row({ id: "scheduled", severity: "outage", startsAt: new Date(Date.now() + minute), endsAt: new Date(Date.now() + 2 * minute) }),
      row({ id: "ended", severity: "outage", startsAt: new Date(Date.now() - 2 * minute), endsAt: new Date(Date.now() - 1000) }),
      row({ id: "warning", severity: "warning", linkUrl: "https://status.example.edu/", linkText: "Status" }),
      row({ id: "outage", severity: "outage", message: "Email is down." }),
      row({ id: "older-notice", startsAt: new Date(Date.now() - 2 * minute) }),
    ] });
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      alerts: [
        { id: "outage", severity: "outage", message: "Email is down.", linkUrl: null, linkText: null },
        { id: "warning", severity: "warning", message: "Message warning", linkUrl: "https://status.example.edu/", linkText: "Status" },
        { id: "notice", severity: "info", message: "Maintenance tonight.", linkUrl: null, linkText: null },
      ],
    });
  });

  it("returns an empty list when nothing is showing", async () => {
    vi.mocked(getUpcomingSiteAlerts).mockResolvedValue({ ok: true, alerts: [
      row({ id: "scheduled", startsAt: new Date(Date.now() + minute), endsAt: new Date(Date.now() + 2 * minute) }),
    ] });
    expect(await (await GET()).json()).toEqual({ alerts: [] });
  });

  it("leaves out a link the banner wouldn't show, as the server render does", async () => {
    vi.mocked(getUpcomingSiteAlerts).mockResolvedValue({ ok: true, alerts: [
      row({ id: "odd", linkUrl: "https://user:secret@status.example.edu/", linkText: "Status" }),
    ] });
    expect(await (await GET()).json()).toEqual({
      alerts: [{ id: "odd", severity: "info", message: "Message odd", linkUrl: null, linkText: null }],
    });
  });

  it("returns 503 without details when the alerts couldn't be read, leaving the logging to the cached read", async () => {
    vi.mocked(getUpcomingSiteAlerts).mockResolvedValue({ ok: false });
    const response = await GET();
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ error: "Service alerts are unavailable." });
    expect(log).not.toHaveBeenCalled();
  });

  it("returns 503 without details if reading the alerts throws anyway, logging at most once a minute", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.mocked(getUpcomingSiteAlerts).mockRejectedValue(new Error("connect ECONNREFUSED 10.0.0.5:5432"));
    const response = await GET();
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.text();
    expect(JSON.parse(body)).toEqual({ error: "Service alerts are unavailable." });
    expect(body).not.toContain("ECONNREFUSED");

    await GET();
    await GET();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith("error", "Service alerts could not be shown.", { error: expect.any(Error) });

    vi.setSystemTime(Date.now() + minute);
    await GET();
    expect(log).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenLastCalledWith("error", "Service alerts could not be shown.", { error: expect.any(Error), skipped: 2 });
  });

  it("lets Next.js handle its own control-flow errors", async () => {
    vi.mocked(getUpcomingSiteAlerts).mockImplementation(async () => notFound());
    await expect(GET()).rejects.toThrow();
    expect(log).not.toHaveBeenCalled();
  });
});
