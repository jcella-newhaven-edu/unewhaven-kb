import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSiteAlert, deleteSiteAlert, endSiteAlert, updateSiteAlert } from "@/lib/admin/alert-actions";
import { getAdminSession, readAdminSession } from "@/lib/admin/auth";
import { getManagedSiteAlert, getUpcomingSiteAlerts, listManagedSiteAlerts } from "@/lib/data/site-alerts";
import { queryRows } from "@/lib/postgres";
import { dateToWallTime } from "@/lib/date-format";
import { createEditor } from "./fixtures";

const { cacheLife, cacheTag, updateTag } = vi.hoisted(() => ({ cacheLife: vi.fn(), cacheTag: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/cache", () => ({ cacheLife, cacheTag, updateTag }));
vi.mock("@/lib/admin/auth", () => ({ getAdminSession: vi.fn(), readAdminSession: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((location: string) => {
    throw new Error(`redirect ${location}`);
  }),
}));

type AlertRow = { severity?: string; message?: string; linkUrl?: string | null; linkText?: string | null; starts: string; ends: string };

/** Inserts an alert with start and end given as SQL interval offsets from now, such as "-1 hour". */
async function insertAlert({ severity = "info", message = "A message", linkUrl = null, linkText = null, starts, ends }: AlertRow) {
  const [row] = await queryRows<{ id: string }>(
    `INSERT INTO site_alerts (severity, message, link_url, link_text, starts_at, ends_at)
     VALUES ($1, $2, $3, $4, now() + $5::interval, now() + $6::interval) RETURNING id::text`,
    [severity, message, linkUrl, linkText, starts, ends],
  );
  return row.id;
}

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.append(name, value);
  return data;
}

let adminId: string;

beforeEach(async () => {
  await queryRows("TRUNCATE site_alerts");
  cacheLife.mockClear();
  cacheTag.mockClear();
  updateTag.mockClear();
  adminId = await createEditor("Alert Admin", "admin");
  const session = { id: adminId, displayName: "Alert Admin", email: null, role: "admin" as const };
  vi.mocked(getAdminSession).mockResolvedValue(session);
  vi.mocked(readAdminSession).mockResolvedValue(session);
});

describe("site_alerts", () => {
  it.each([
    ["an unknown severity", { severity: "critical", starts: "-1 hour", ends: "1 hour" }, /site_alerts_severity_check/],
    ["an empty message", { message: "", starts: "-1 hour", ends: "1 hour" }, /site_alerts_message_check/],
    ["a blank message", { message: "   ", starts: "-1 hour", ends: "1 hour" }, /site_alerts_message_check/],
    ["a long message", { message: "a".repeat(301), starts: "-1 hour", ends: "1 hour" }, /site_alerts_message_check/],
    ["an http link", { linkUrl: "http://example.edu", starts: "-1 hour", ends: "1 hour" }, /site_alerts_link_url_check/],
    ["a javascript link", { linkUrl: "javascript:alert(1)", starts: "-1 hour", ends: "1 hour" }, /site_alerts_link_url_check/],
    ["a bare https://", { linkUrl: "https://", starts: "-1 hour", ends: "1 hour" }, /site_alerts_link_url_check/],
    ["link text without a link", { linkText: "Status", starts: "-1 hour", ends: "1 hour" }, /site_alerts_link_text_needs_url/],
    ["an end before the start", { starts: "1 hour", ends: "-1 hour" }, /site_alerts_ends_after_start/],
    ["an end equal to the start", { starts: "0", ends: "0" }, /site_alerts_ends_after_start/],
  ])("rejects %s", async (_name, row, constraint) => {
    await expect(insertAlert(row)).rejects.toThrow(constraint);
  });

  it("keeps an alert when the admin who posted it is removed", async () => {
    const soon = dateToWallTime(new Date(Date.now() + 3_600_000));
    await expect(createSiteAlert({}, form({ severity: "warning", message: "Kept", endsAt: soon }))).rejects.toThrow("redirect");
    await queryRows("DELETE FROM admin_accounts WHERE id = $1", [adminId]);
    const rows = await queryRows<{ created_by: string | null; updated_by: string | null }>(
      "SELECT created_by, updated_by FROM site_alerts",
    );
    expect(rows).toEqual([{ created_by: null, updated_by: null }]);
  });
});

describe("getUpcomingSiteAlerts", () => {
  it("returns active and scheduled alerts but not ended ones, cached briefly under the site-alerts tag", async () => {
    const active = await insertAlert({ message: "Active", starts: "-1 hour", ends: "1 hour" });
    const scheduled = await insertAlert({ message: "Scheduled", starts: "1 hour", ends: "2 hours" });
    await insertAlert({ message: "Ended", starts: "-2 hours", ends: "-1 hour" });

    const upcoming = await getUpcomingSiteAlerts();
    if (!upcoming.ok) throw new Error("expected the alerts");
    const { alerts } = upcoming;
    expect(alerts.map(({ id }) => id)).toEqual([active, scheduled]);
    expect(alerts[0]).toMatchObject({ severity: "info", message: "Active", linkUrl: null, linkText: null });
    expect(alerts[0].startsAt).toBeInstanceOf(Date);
    expect(cacheTag).toHaveBeenCalledWith("site-alerts");
    expect(cacheLife).toHaveBeenCalledExactlyOnceWith({ stale: 30, revalidate: 60, expire: 300 });
  });
});

describe("listManagedSiteAlerts and getManagedSiteAlert", () => {
  it("list every alert that hasn't ended and the recently ended ones, for administrators", async () => {
    await insertAlert({ starts: "-1 hour", ends: "1 hour" });
    for (let index = 0; index < 22; index += 1) await insertAlert({ starts: "-3 days", ends: `-${index + 1} minutes` });
    const alerts = await listManagedSiteAlerts();
    expect(alerts).toHaveLength(21);

    const alert = await getManagedSiteAlert(alerts[0].id);
    expect(alert).toMatchObject({ id: alerts[0].id, updatedToken: expect.stringMatching(/^\d+$/) });
    expect(await getManagedSiteAlert("not-a-uuid")).toBeNull();
    expect(await getManagedSiteAlert("7f0c2a52-4d9b-4f39-8f5e-6f3bb0f0b0a1")).toBeNull();
  });

  it("list alerts that haven't ended by start time, even after an edit", async () => {
    const later = await insertAlert({ message: "Later", starts: "3 hours", ends: "4 hours" });
    const sooner = await insertAlert({ message: "Sooner", starts: "1 hour", ends: "4 hours" });
    const active = await insertAlert({ message: "Active", starts: "-1 hour", ends: "4 hours" });
    // An edit writes a new row version, which a scan without an order returns after the others.
    await queryRows("UPDATE site_alerts SET message = 'Sooner, edited' WHERE id = $1", [sooner]);
    expect((await listManagedSiteAlerts()).map(({ id }) => id)).toEqual([active, sooner, later]);
  });

  it("send editors back to the dashboard", async () => {
    vi.mocked(getAdminSession).mockResolvedValue({ id: adminId, displayName: "Editor", email: null, role: "editor" });
    await expect(listManagedSiteAlerts()).rejects.toThrow("redirect /admin");
    await expect(getManagedSiteAlert("7f0c2a52-4d9b-4f39-8f5e-6f3bb0f0b0a1")).rejects.toThrow("redirect /admin");
  });
});

describe("alert actions", () => {
  it("create, edit, end and delete an alert", async () => {
    const inAnHour = dateToWallTime(new Date(Date.now() + 3_600_000));
    await expect(createSiteAlert({}, form({
      severity: "outage",
      message: "Email is down.",
      linkUrl: "https://status.example.edu",
      linkText: "Status page",
      startsAt: "",
      endsAt: inAnHour,
    }))).rejects.toThrow("redirect /admin/alerts?saved=created");
    expect(updateTag).toHaveBeenCalledWith("site-alerts");

    const [created] = await listManagedSiteAlerts();
    expect(created).toMatchObject({
      severity: "outage",
      message: "Email is down.",
      linkUrl: "https://status.example.edu/",
      linkText: "Status page",
      createdByName: "Alert Admin",
    });

    const inTwoHours = dateToWallTime(new Date(Date.now() + 7_200_000));
    const edit = {
      id: created.id,
      updatedToken: created.updatedToken,
      severity: "warning",
      message: "Email is slow.",
      linkUrl: "",
      linkText: "",
      startsAt: dateToWallTime(created.startsAt),
      endsAt: inTwoHours,
    };
    await expect(updateSiteAlert({}, form(edit))).rejects.toThrow("redirect /admin/alerts?saved=updated");
    // The same form again carries the old token, so it is refused.
    expect(await updateSiteAlert({}, form(edit))).toEqual({ error: expect.stringMatching(/changed or was removed/) });

    const [edited] = await listManagedSiteAlerts();
    expect(edited).toMatchObject({ severity: "warning", message: "Email is slow.", linkUrl: null, linkText: null });

    await expect(endSiteAlert({}, form({ id: created.id }))).rejects.toThrow("redirect /admin/alerts?saved=ended");
    expect(await getUpcomingSiteAlerts()).toEqual({ ok: true, alerts: [] });
    expect(await endSiteAlert({}, form({ id: created.id }))).toEqual({ error: expect.stringMatching(/showing now/) });

    await expect(deleteSiteAlert({}, form({ id: created.id }))).rejects.toThrow("redirect /admin/alerts?saved=deleted");
    expect(await listManagedSiteAlerts()).toEqual([]);
  });

  it("keeps the start of an alert posted to start now when only its message is edited", async () => {
    const inAnHour = dateToWallTime(new Date(Date.now() + 3_600_000));
    await expect(createSiteAlert({}, form({ severity: "warning", message: "Email is slow.", startsAt: "", endsAt: inAnHour })))
      .rejects.toThrow("redirect /admin/alerts?saved=created");
    const [created] = await listManagedSiteAlerts();

    // The edit form shows the times to the minute, as the edit page fills them in.
    await expect(updateSiteAlert({}, form({
      id: created.id,
      updatedToken: created.updatedToken,
      severity: "warning",
      message: "Email is slow again.",
      linkUrl: "",
      linkText: "",
      startsAt: dateToWallTime(created.startsAt),
      endsAt: dateToWallTime(created.endsAt),
    }))).rejects.toThrow("redirect /admin/alerts?saved=updated");

    const [edited] = await listManagedSiteAlerts();
    expect(edited.startsAt.getTime()).toBe(created.startsAt.getTime());
    expect(edited.endsAt.getTime()).toBe(created.endsAt.getTime());
    const [event] = await queryRows<{ details: Record<string, unknown> }>(
      "SELECT details FROM audit_events WHERE action = 'alert.updated' AND entity_id = $1",
      [created.id],
    );
    expect(event.details).toEqual({ changed: ["message"] });
  });

  it("can't end a scheduled alert, which an admin edits or deletes instead", async () => {
    const id = await insertAlert({ starts: "1 hour", ends: "2 hours" });
    expect(await endSiteAlert({}, form({ id }))).toEqual({ error: expect.stringMatching(/showing now/) });
  });

  it("refuse editors without touching the table", async () => {
    const id = await insertAlert({ starts: "-1 hour", ends: "1 hour" });
    vi.mocked(readAdminSession).mockResolvedValue({ id: adminId, displayName: "Editor", email: null, role: "editor" });
    expect(await endSiteAlert({}, form({ id }))).toEqual({ error: "Only administrators can manage service alerts." });
    expect(await deleteSiteAlert({}, form({ id }))).toEqual({ error: "Only administrators can manage service alerts." });
    const [{ count }] = await queryRows<{ count: number }>(
      "SELECT count(*)::integer AS count FROM site_alerts WHERE ends_at > now()",
    );
    expect(count).toBe(1);
  });
});
