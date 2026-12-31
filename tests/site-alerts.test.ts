import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSiteAlert, deleteSiteAlert, endSiteAlert, updateSiteAlert } from "@/lib/admin/alert-actions";
import { recordAudit } from "@/lib/admin/audit";
import { readAdminSession } from "@/lib/admin/auth";
import { queryRows, withTransaction } from "@/lib/postgres";
import {
  activeSiteAlerts,
  ALERT_MAX_DAYS_AHEAD,
  alertsByStatus,
  alertStatus,
  parseSiteAlertForm,
  validAlertLink,
  type SiteAlert,
} from "@/lib/site-alerts";
import { dateToWallTime, wallTimeToDate } from "@/lib/date-format";
import { cacheLife, cacheTag, updateTag } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { getUpcomingSiteAlerts, resetLastSiteAlerts, SITE_ALERTS_FAILURE_SECONDS } from "@/lib/data/site-alerts";
import { log } from "@/lib/log";
import { resetThrottledLogs } from "@/lib/throttled-log";

vi.mock("@/lib/admin/auth", () => ({ readAdminSession: vi.fn(), getAdminSession: vi.fn() }));
const client = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/lib/postgres", () => ({
  queryRows: vi.fn(),
  withTransaction: vi.fn((run: (transaction: typeof client) => Promise<unknown>) => run(client)),
}));
vi.mock("@/lib/admin/audit", () => ({
  auditActor: (session: unknown) => session,
  recordAudit: vi.fn(),
}));
vi.mock("@/lib/log", () => ({ log: vi.fn() }));
vi.mock("next/cache", () => ({ updateTag: vi.fn(), cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("next/navigation", async (importOriginal) => ({
  notFound: (await importOriginal<typeof import("next/navigation")>()).notFound,
  unstable_rethrow: (await importOriginal<typeof import("next/navigation")>()).unstable_rethrow,
  redirect: vi.fn((location: string) => {
    throw new Error(`redirect ${location}`);
  }),
}));

const now = new Date("2026-12-24T15:00:00Z"); // 10:00 AM Eastern Standard Time

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.append(name, value);
  return data;
}

const valid = {
  severity: "outage",
  message: "Wi-Fi is down in Bartels Hall.",
  linkUrl: "",
  linkText: "",
  startsAt: "",
  endsAt: "2026-12-24T17:00",
};

describe("validAlertLink", () => {
  it("accepts https addresses and normalizes them", () => {
    expect(validAlertLink("https://status.example.edu/wifi")).toBe("https://status.example.edu/wifi");
    expect(validAlertLink("HTTPS://Status.Example.edu")).toBe("https://status.example.edu/");
  });

  it.each([
    "http://status.example.edu",
    "javascript:alert(1)",
    "//status.example.edu",
    "/status",
    "https://",
    "https://user:pass@status.example.edu",
    "https://status.example.edu/a b",
    `https://example.edu/${"a".repeat(2000)}`,
  ])("rejects %j", (value) => {
    expect(validAlertLink(value)).toBeNull();
  });
});

describe("parseSiteAlertForm", () => {
  it("accepts an alert that starts now, with the message on one line", () => {
    const result = parseSiteAlertForm(form({ ...valid, message: "  Wi-Fi is down\nin   Bartels Hall.  " }), now);
    expect(result).toEqual({
      data: {
        severity: "outage",
        message: "Wi-Fi is down in Bartels Hall.",
        linkUrl: null,
        linkText: null,
        startsAt: now,
        endsAt: new Date("2026-12-24T22:00:00Z"),
      },
    });
  });

  it("keeps a link and its text", () => {
    const result = parseSiteAlertForm(form({ ...valid, linkUrl: " https://status.example.edu ", linkText: "Status page" }), now);
    expect(result).toMatchObject({ data: { linkUrl: "https://status.example.edu/", linkText: "Status page" } });
  });

  it.each([
    ["an unknown severity", { severity: "critical" }, "severity"],
    ["an empty message", { message: "   " }, "message"],
    ["a long message", { message: "a".repeat(301) }, "message"],
    ["a control character", { message: "Down\u0007" }, "message"],
    ["an http link", { linkUrl: "http://status.example.edu" }, "linkUrl"],
    ["a javascript link", { linkUrl: "javascript:alert(1)" }, "linkUrl"],
    ["link text without a link", { linkText: "Status" }, "linkText"],
    ["long link text", { linkUrl: "https://status.example.edu", linkText: "a".repeat(81) }, "linkText"],
    ["a bad start", { startsAt: "tomorrow" }, "startsAt"],
    ["no end", { endsAt: "" }, "endsAt"],
    ["an end in the past", { endsAt: "2026-12-24T09:00" }, "endsAt"],
    ["an end before the start", { startsAt: "2026-12-25T10:00", endsAt: "2026-12-25T09:00" }, "endsAt"],
    ["an end over a year away", { endsAt: "2028-01-01T10:00" }, "endsAt"],
  ])("rejects %s", (_name, fields, field) => {
    const result = parseSiteAlertForm(form({ ...valid, ...fields }), now);
    expect(result).toHaveProperty(["fieldErrors", field]);
  });

  it("rejects repeated fields", () => {
    const data = form(valid);
    data.append("message", "Second message");
    expect(parseSiteAlertForm(data, now)).toHaveProperty(["fieldErrors", "message"]);
  });

  it("allows an end just inside the limit", () => {
    const end = new Date(now.getTime() + (ALERT_MAX_DAYS_AHEAD * 86_400_000) - 60_000);
    expect(parseSiteAlertForm(form({ ...valid, endsAt: dateToWallTime(end) }), now)).toHaveProperty("data");
  });
});

describe("activeSiteAlerts", () => {
  const alert = (id: string, severity: SiteAlert["severity"], startsAt: string, endsAt: string): SiteAlert => ({
    id, severity, message: id, linkUrl: null, linkText: null, startsAt: new Date(startsAt), endsAt: new Date(endsAt),
  });

  it("shows alerts from their start until just before their end", () => {
    const window = alert("a", "info", "2026-12-24T15:00:00Z", "2026-12-24T16:00:00Z");
    expect(activeSiteAlerts([window], new Date("2026-12-24T14:59:59Z"))).toEqual([]);
    expect(activeSiteAlerts([window], new Date("2026-12-24T15:00:00Z"))).toEqual([window]);
    expect(activeSiteAlerts([window], new Date("2026-12-24T16:00:00Z"))).toEqual([]);
    expect(alertStatus(window, new Date("2026-12-24T14:00:00Z"))).toBe("scheduled");
    expect(alertStatus(window, new Date("2026-12-24T15:30:00Z"))).toBe("active");
    expect(alertStatus(window, new Date("2026-12-24T16:00:00Z"))).toBe("ended");
  });

  it("puts the most severe first, then the newest, and shows at most three", () => {
    const alerts = [
      alert("old-info", "info", "2026-12-24T10:00:00Z", "2026-12-25T00:00:00Z"),
      alert("warning", "warning", "2026-12-24T11:00:00Z", "2026-12-25T00:00:00Z"),
      alert("new-info", "info", "2026-12-24T12:00:00Z", "2026-12-25T00:00:00Z"),
      alert("outage", "outage", "2026-12-24T09:00:00Z", "2026-12-25T00:00:00Z"),
    ];
    expect(activeSiteAlerts(alerts, now).map(({ id }) => id)).toEqual(["outage", "warning", "new-info"]);
  });
});

describe("alertsByStatus", () => {
  const alert = (id: string, startsAt: string, endsAt: string) => ({ id, startsAt: new Date(startsAt), endsAt: new Date(endsAt) });

  it("lists active and scheduled alerts by start time and ended ones the latest first, whatever order they come in", () => {
    const alerts = [
      alert("scheduled-late", "2026-12-24T18:00:00Z", "2026-12-24T19:00:00Z"),
      alert("ended-early", "2026-12-24T08:00:00Z", "2026-12-24T09:00:00Z"),
      alert("active-late", "2026-12-24T14:00:00Z", "2026-12-24T19:00:00Z"),
      alert("scheduled-b", "2026-12-24T16:00:00Z", "2026-12-24T19:00:00Z"),
      alert("ended-late", "2026-12-24T08:00:00Z", "2026-12-24T12:00:00Z"),
      alert("active-early", "2026-12-24T10:00:00Z", "2026-12-24T19:00:00Z"),
      alert("scheduled-a", "2026-12-24T16:00:00Z", "2026-12-24T20:00:00Z"),
    ];
    const ids = (list: { id: string }[]) => list.map(({ id }) => id);
    const byStatus = alertsByStatus(alerts, now);
    expect(ids(byStatus.active)).toEqual(["active-early", "active-late"]);
    expect(ids(byStatus.scheduled)).toEqual(["scheduled-a", "scheduled-b", "scheduled-late"]);
    expect(ids(byStatus.ended)).toEqual(["ended-late", "ended-early"]);
    expect(alertsByStatus([], now)).toEqual({ active: [], scheduled: [], ended: [] });
  });
});

describe("getUpcomingSiteAlerts", () => {
  beforeEach(() => {
    vi.mocked(queryRows).mockReset();
    vi.mocked(cacheLife).mockReset();
    vi.mocked(cacheTag).mockReset();
    vi.mocked(log).mockReset();
    resetThrottledLogs();
    resetLastSiteAlerts();
  });

  it("returns the alerts, cached under the site-alerts tag with one lifetime", async () => {
    vi.mocked(queryRows).mockResolvedValue([]);
    expect(await getUpcomingSiteAlerts()).toEqual({ ok: true, alerts: [] });
    expect(cacheTag).toHaveBeenCalledWith("site-alerts");
    expect(cacheLife).toHaveBeenCalledExactlyOnceWith({ stale: 30, revalidate: 60, expire: 300 });
    expect(log).not.toHaveBeenCalled();
  });

  it("returns a failure instead of throwing when nothing was read before, cached for a few seconds, and logs the real error at most once a minute", async () => {
    vi.mocked(queryRows).mockRejectedValue(new Error("connect ECONNREFUSED 10.0.0.5:5432"));
    expect(await getUpcomingSiteAlerts()).toEqual({ ok: false });
    expect(await getUpcomingSiteAlerts()).toEqual({ ok: false });
    expect(SITE_ALERTS_FAILURE_SECONDS).toBeLessThanOrEqual(10);
    expect(cacheLife).toHaveBeenCalledTimes(2);
    expect(cacheLife).toHaveBeenCalledWith({
      stale: SITE_ALERTS_FAILURE_SECONDS,
      revalidate: SITE_ALERTS_FAILURE_SECONDS,
      expire: SITE_ALERTS_FAILURE_SECONDS * 2,
    });
    expect(log).toHaveBeenCalledExactlyOnceWith("error", "Service alerts could not be loaded.", {
      error: expect.objectContaining({ message: "connect ECONNREFUSED 10.0.0.5:5432" }),
    });
  });

  const failureLife = {
    stale: SITE_ALERTS_FAILURE_SECONDS,
    revalidate: SITE_ALERTS_FAILURE_SECONDS,
    expire: SITE_ALERTS_FAILURE_SECONDS * 2,
  };
  const outage: SiteAlert = {
    id: "7f0c2a52-4d9b-4f39-8f5e-6f3bb0f0b0a1",
    severity: "outage",
    message: "The database is down.",
    linkUrl: null,
    linkText: null,
    startsAt: new Date("2026-12-24T14:00:00Z"),
    endsAt: new Date("2026-12-24T18:00:00Z"),
  };

  it("keeps the last good alerts after a failure, so the cache doesn't replace them with nothing", async () => {
    vi.mocked(queryRows).mockResolvedValueOnce([outage]);
    expect(await getUpcomingSiteAlerts()).toEqual({ ok: true, alerts: [outage] });

    vi.mocked(cacheLife).mockClear();
    vi.mocked(queryRows).mockRejectedValue(new Error("connect ECONNREFUSED 10.0.0.5:5432"));
    expect(await getUpcomingSiteAlerts()).toEqual({ ok: true, alerts: [outage] });
    // Cached only briefly, so the database is tried again soon.
    expect(cacheLife).toHaveBeenCalledExactlyOnceWith(failureLife);
    expect(log).toHaveBeenCalledExactlyOnceWith("error", "Service alerts could not be loaded.", expect.anything());
  });

  it("replaces the last good alerts with the next successful read, such as after an admin change", async () => {
    vi.mocked(queryRows).mockResolvedValueOnce([outage]);
    await getUpcomingSiteAlerts();
    vi.mocked(queryRows).mockRejectedValueOnce(new Error("connection refused"));
    expect(await getUpcomingSiteAlerts()).toEqual({ ok: true, alerts: [outage] });

    // The alert was ended meanwhile; the database is back.
    vi.mocked(queryRows).mockResolvedValueOnce([]);
    expect(await getUpcomingSiteAlerts()).toEqual({ ok: true, alerts: [] });
    vi.mocked(queryRows).mockRejectedValueOnce(new Error("connection refused"));
    expect(await getUpcomingSiteAlerts()).toEqual({ ok: true, alerts: [] });
  });

  it("lets Next.js handle its own control-flow errors", async () => {
    vi.mocked(queryRows).mockImplementation(async () => notFound());
    await expect(getUpcomingSiteAlerts()).rejects.toThrow();
    expect(log).not.toHaveBeenCalled();
  });
});

describe("alert actions", () => {
  const actions = { createSiteAlert, updateSiteAlert, endSiteAlert, deleteSiteAlert };
  const id = "7f0c2a52-4d9b-4f39-8f5e-6f3bb0f0b0a1";

  const stored = {
    severity: "warning",
    message: "Planned maintenance tonight.",
    linkUrl: null,
    linkText: null,
    startsAt: new Date("2026-12-24T14:00:00Z"),
    endsAt: new Date("2026-12-24T18:00:00Z"),
  };

  beforeEach(() => {
    vi.mocked(readAdminSession).mockReset();
    client.query.mockReset();
    vi.mocked(withTransaction).mockClear();
    vi.mocked(recordAudit).mockReset();
    vi.mocked(updateTag).mockReset();
    vi.mocked(redirect).mockClear();
  });

  const refusals = Object.entries(actions).flatMap(([name, action]) => (
    (["editor", "student_worker"] as const).map((role) => [name, role, action] as const)
  ));
  it.each(refusals)(
    "%s refuses a signed-in %s",
    async (_name, role, action) => {
      vi.mocked(readAdminSession).mockResolvedValue({ id: "e", displayName: "Editor", email: null, role });
      expect(await action({}, form({ ...valid, id, updatedToken: "1" }))).toEqual({ error: "Only administrators can manage service alerts." });
      expect(withTransaction).not.toHaveBeenCalled();
      expect(recordAudit).not.toHaveBeenCalled();
      expect(updateTag).not.toHaveBeenCalled();
    },
  );

  it.each(Object.entries(actions))("%s asks a signed-out admin to sign in again", async (_name, action) => {
    vi.mocked(readAdminSession).mockResolvedValue(null);
    expect(await action({}, form(valid))).toMatchObject({ signInRequired: true });
    vi.mocked(readAdminSession).mockResolvedValue(undefined);
    expect(await action({}, form(valid))).toEqual({ error: "Your sign-in could not be checked. Try again." });
    expect(withTransaction).not.toHaveBeenCalled();
  });

  describe("for an administrator", () => {
    beforeEach(() => {
      vi.mocked(readAdminSession).mockResolvedValue({ id: "admin-id", displayName: "Admin", email: null, role: "admin" });
    });

    it("posts a valid alert, records it in the audit log, updates the banner's cache tag and returns to the list", async () => {
      client.query.mockResolvedValue({ rows: [{ id }] });
      // An end more than a year away is refused before the database.
      expect(await createSiteAlert({}, form({ ...valid, endsAt: "2099-01-01T00:00" }))).toHaveProperty(["fieldErrors", "endsAt"]);
      expect(withTransaction).not.toHaveBeenCalled();
      expect(recordAudit).not.toHaveBeenCalled();

      const soon = dateToWallTime(new Date(Date.now() + 3_600_000));
      await expect(createSiteAlert({}, form({ ...valid, endsAt: soon }))).rejects.toThrow("redirect /admin/alerts?saved=created");
      const [, values] = client.query.mock.calls[0];
      expect(values?.slice(0, 4)).toEqual(["outage", "Wi-Fi is down in Bartels Hall.", null, null]);
      expect(values?.[6]).toBe("admin-id");
      expect(recordAudit).toHaveBeenCalledWith(client, expect.objectContaining({ id: "admin-id" }), {
        action: "alert.created",
        entityId: id,
        entityLabel: "Wi-Fi is down in Bartels Hall.",
        details: { severity: "outage", startsAt: expect.any(Date), endsAt: wallTimeToDate(soon), link: false },
      });
      expect(updateTag).toHaveBeenCalledWith("site-alerts");
    });

    it("returns field errors without saving or recording anything", async () => {
      expect(await createSiteAlert({}, form({ ...valid, linkUrl: "http://example.edu" }))).toHaveProperty(["fieldErrors", "linkUrl"]);
      expect(withTransaction).not.toHaveBeenCalled();
      expect(recordAudit).not.toHaveBeenCalled();
    });

    it("records which fields an edit changed, with the old and new severity and times", async () => {
      client.query.mockResolvedValue({ rows: [stored] });
      const later = dateToWallTime(new Date(Date.now() + 7_200_000));
      await expect(updateSiteAlert({}, form({ ...valid, endsAt: later, id, updatedToken: "5" })))
        .rejects.toThrow("redirect /admin/alerts?saved=updated");
      expect(recordAudit).toHaveBeenCalledWith(client, expect.anything(), {
        action: "alert.updated",
        entityId: id,
        entityLabel: valid.message,
        details: {
          changed: ["severity", "message", "startsAt", "endsAt"],
          severity: { from: "warning", to: "outage" },
          startsAt: { from: stored.startsAt, to: expect.any(Date) },
          endsAt: { from: stored.endsAt, to: wallTimeToDate(later) },
        },
      });
    });

    it("keeps the seconds of an untouched start, so a message edit doesn't move or log the start", async () => {
      // Posted to start now, so the start has seconds the form's minute field can't show.
      const startedNow = new Date(Date.now() - 60_000);
      startedNow.setSeconds(27, 412);
      const endsAt = new Date(Date.now() + 7_200_000);
      endsAt.setSeconds(0, 0);
      client.query.mockResolvedValue({ rows: [{ ...stored, startsAt: startedNow, endsAt }] });
      await expect(updateSiteAlert({}, form({
        ...valid,
        severity: stored.severity,
        startsAt: dateToWallTime(startedNow),
        endsAt: dateToWallTime(endsAt),
        id,
        updatedToken: "5",
      }))).rejects.toThrow("redirect /admin/alerts?saved=updated");
      const [, values] = client.query.mock.calls[1];
      expect(values?.slice(5, 7)).toEqual([startedNow, endsAt]);
      expect(recordAudit).toHaveBeenCalledWith(client, expect.anything(), expect.objectContaining({
        details: { changed: ["message"] },
      }));
    });

    it("reports a stale edit, an alert that isn't showing, and a deleted alert", async () => {
      client.query.mockResolvedValue({ rows: [] });
      const soon = dateToWallTime(new Date(Date.now() + 3_600_000));
      expect(await updateSiteAlert({}, form({ ...valid, endsAt: soon, id, updatedToken: "5" })))
        .toEqual({ error: expect.stringMatching(/changed or was removed/) });
      expect(await updateSiteAlert({}, form({ ...valid, endsAt: soon, id: "not-a-uuid", updatedToken: "5" })))
        .toEqual({ error: expect.stringMatching(/changed or was removed/) });
      expect(await endSiteAlert({}, form({ id }))).toEqual({ error: expect.stringMatching(/showing now/) });
      expect(await deleteSiteAlert({}, form({ id }))).toEqual({ error: expect.stringMatching(/already deleted/) });
      expect(updateTag).not.toHaveBeenCalled();
      expect(recordAudit).not.toHaveBeenCalled();
    });

    it("ends and deletes alerts, recording each with a snapshot of a deleted alert, and updating the banner each time", async () => {
      const ended = new Date("2026-12-24T15:00:00Z");
      client.query.mockImplementation(async (sql: string) => ({ rows: [sql.includes("RETURNING ends_at") ? { endsAt: ended } : stored] }));
      await expect(endSiteAlert({}, form({ id }))).rejects.toThrow("redirect /admin/alerts?saved=ended");
      await expect(deleteSiteAlert({}, form({ id }))).rejects.toThrow("redirect /admin/alerts?saved=deleted");
      expect(vi.mocked(recordAudit).mock.calls.map(([, , event]) => event)).toEqual([
        {
          action: "alert.ended",
          entityId: id,
          entityLabel: stored.message,
          details: { changed: ["endsAt"], endsAt: { from: stored.endsAt, to: ended } },
        },
        { action: "alert.deleted", entityId: id, entityLabel: stored.message, details: stored },
      ]);
      expect(updateTag).toHaveBeenCalledTimes(2);
    });

    it("turns a database failure, including one writing the audit event, into a form error", async () => {
      vi.mocked(withTransaction).mockRejectedValueOnce(new Error("connection refused"));
      expect(await deleteSiteAlert({}, form({ id }))).toEqual({ error: "The alert could not be deleted. Try again." });
      client.query.mockResolvedValue({ rows: [stored] });
      vi.mocked(recordAudit).mockRejectedValueOnce(new Error("audit_events_action_check"));
      expect(await deleteSiteAlert({}, form({ id }))).toEqual({ error: "The alert could not be deleted. Try again." });
      expect(updateTag).not.toHaveBeenCalled();
    });
  });
});
