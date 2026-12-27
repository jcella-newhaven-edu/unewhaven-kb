"use server";

import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { auditActor, recordAudit } from "@/lib/admin/audit";
import { readAdminSession, type AdminSession } from "@/lib/admin/auth";
import { isAlertId, SITE_ALERTS_TAG } from "@/lib/data/site-alerts";
import { log } from "@/lib/log";
import { withTransaction } from "@/lib/postgres";
import { keepUnchangedTime } from "@/lib/date-format";
import { parseSiteAlertForm, type SiteAlert, type SiteAlertFieldErrors } from "@/lib/site-alerts";

export type AlertActionState = {
  error?: string;
  fieldErrors?: SiteAlertFieldErrors;
  /** The session expired or is missing: the admin can sign in again in another tab and retry. */
  signInRequired?: boolean;
};

const signIn = { error: "Sign in with an administrator account to manage service alerts.", signInRequired: true };
const sessionUnavailable = { error: "Your sign-in could not be checked. Try again." };
const adminOnly = { error: "Only administrators can manage service alerts." };
const staleAlert = { error: "This alert changed or was removed. Reload the page before trying again." };

/** The administrator's session, or the state to return instead. */
async function administrator(): Promise<{ session: AdminSession } | { failure: AlertActionState }> {
  const session = await readAdminSession();
  if (session === undefined) return { failure: sessionUnavailable };
  if (session === null) return { failure: signIn };
  if (session.role !== "admin") return { failure: adminOnly };
  return { session };
}

function formValue(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

type StoredAlert = Omit<SiteAlert, "id">;

const storedFields = `severity, message, link_url AS "linkUrl", link_text AS "linkText", starts_at AS "startsAt", ends_at AS "endsAt"`;

/** Changed alert fields as audit details: old and new severity and times; the message and link by name. */
function alertChanges(before: StoredAlert, after: StoredAlert) {
  const changed: string[] = [];
  const details: Record<string, unknown> = {};
  if (before.severity !== after.severity) {
    changed.push("severity");
    details.severity = { from: before.severity, to: after.severity };
  }
  if (before.message !== after.message) changed.push("message");
  if (before.linkUrl !== after.linkUrl || before.linkText !== after.linkText) changed.push("link");
  for (const key of ["startsAt", "endsAt"] as const) {
    if (before[key].getTime() !== after[key].getTime()) {
      changed.push(key);
      details[key] = { from: before[key], to: after[key] };
    }
  }
  return { changed, ...details };
}

// The banner caches alerts under this tag; updating it shows the change on the next request.
function refreshBanner() {
  updateTag(SITE_ALERTS_TAG);
}

export async function createSiteAlert(_previous: AlertActionState, form: FormData): Promise<AlertActionState> {
  const access = await administrator();
  if ("failure" in access) return access.failure;
  const parsed = parseSiteAlertForm(form, new Date());
  if ("fieldErrors" in parsed) return parsed;
  const { severity, message, linkUrl, linkText, startsAt, endsAt } = parsed.data;

  try {
    await withTransaction(async (client) => {
      const { rows: [created] } = await client.query<{ id: string }>(
        `INSERT INTO site_alerts (severity, message, link_url, link_text, starts_at, ends_at, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $7) RETURNING id::text`,
        [severity, message, linkUrl, linkText, startsAt, endsAt, access.session.id],
      );
      await recordAudit(client, auditActor(access.session), {
        action: "alert.created",
        entityId: created.id,
        entityLabel: message,
        details: { severity, startsAt, endsAt, link: linkUrl !== null },
      });
    });
  } catch (error) {
    log("error", "Service alert insert failed.", { error });
    return { error: "The alert could not be saved. Try again." };
  }

  refreshBanner();
  redirect("/admin/alerts?saved=created");
}

export async function updateSiteAlert(_previous: AlertActionState, form: FormData): Promise<AlertActionState> {
  const access = await administrator();
  if ("failure" in access) return access.failure;
  const id = formValue(form, "id");
  const updatedToken = formValue(form, "updatedToken");
  if (!isAlertId(id) || !/^\d{1,10}$/.test(updatedToken)) return staleAlert;
  const parsed = parseSiteAlertForm(form, new Date());
  if ("fieldErrors" in parsed) return parsed;
  const { severity, message, linkUrl, linkText } = parsed.data;

  try {
    const saved = await withTransaction(async (client) => {
      const { rows: [before] } = await client.query<StoredAlert>(
        `SELECT ${storedFields} FROM site_alerts WHERE id = $1 AND xmin::text = $2 FOR UPDATE`,
        [id, updatedToken],
      );
      if (!before) return false;
      // Keep the stored seconds of a time the admin didn't change, so it isn't logged as a change.
      const after = {
        ...parsed.data,
        startsAt: keepUnchangedTime(before.startsAt, parsed.data.startsAt),
        endsAt: keepUnchangedTime(before.endsAt, parsed.data.endsAt),
      };
      await client.query(
        `UPDATE site_alerts
         SET severity = $2, message = $3, link_url = $4, link_text = $5, starts_at = $6, ends_at = $7,
             updated_by = $8, updated_at = statement_timestamp()
         WHERE id = $1`,
        [id, severity, message, linkUrl, linkText, after.startsAt, after.endsAt, access.session.id],
      );
      await recordAudit(client, auditActor(access.session), {
        action: "alert.updated",
        entityId: id,
        entityLabel: message,
        details: alertChanges(before, after),
      });
      return true;
    });
    if (!saved) return staleAlert;
  } catch (error) {
    log("error", "Service alert update failed.", { error });
    return { error: "The alert could not be saved. Try again." };
  }

  refreshBanner();
  redirect("/admin/alerts?saved=updated");
}

/** Takes an active alert down now by moving its end time to now. */
export async function endSiteAlert(_previous: AlertActionState, form: FormData): Promise<AlertActionState> {
  const access = await administrator();
  if ("failure" in access) return access.failure;
  const id = formValue(form, "id");
  if (!isAlertId(id)) return staleAlert;

  try {
    const ended = await withTransaction(async (client) => {
      const { rows: [before] } = await client.query<StoredAlert>(
        `SELECT ${storedFields} FROM site_alerts
         WHERE id = $1 AND starts_at < statement_timestamp() AND ends_at > statement_timestamp() FOR UPDATE`,
        [id],
      );
      if (!before) return false;
      const { rows: [after] } = await client.query<{ endsAt: Date }>(
        `UPDATE site_alerts
         SET ends_at = statement_timestamp(), updated_by = $2, updated_at = statement_timestamp()
         WHERE id = $1 AND starts_at < statement_timestamp() AND ends_at > statement_timestamp()
         RETURNING ends_at AS "endsAt"`,
        [id, access.session.id],
      );
      if (!after) return false;
      await recordAudit(client, auditActor(access.session), {
        action: "alert.ended",
        entityId: id,
        entityLabel: before.message,
        details: { changed: ["endsAt"], endsAt: { from: before.endsAt, to: after.endsAt } },
      });
      return true;
    });
    if (!ended) return { error: "This alert isn't showing now. Reload the page to see its current state." };
  } catch (error) {
    log("error", "Ending a service alert failed.", { error });
    return { error: "The alert could not be ended. Try again." };
  }

  refreshBanner();
  redirect("/admin/alerts?saved=ended");
}

export async function deleteSiteAlert(_previous: AlertActionState, form: FormData): Promise<AlertActionState> {
  const access = await administrator();
  if ("failure" in access) return access.failure;
  const id = formValue(form, "id");
  if (!isAlertId(id)) return staleAlert;

  try {
    const deleted = await withTransaction(async (client) => {
      const { rows: [before] } = await client.query<StoredAlert>(
        `DELETE FROM site_alerts WHERE id = $1
         RETURNING severity, message, link_url AS "linkUrl", link_text AS "linkText", starts_at AS "startsAt", ends_at AS "endsAt"`,
        [id],
      );
      if (!before) return false;
      // Everything the alert showed, so it can be posted again by hand.
      await recordAudit(client, auditActor(access.session), {
        action: "alert.deleted",
        entityId: id,
        entityLabel: before.message,
        details: { ...before },
      });
      return true;
    });
    if (!deleted) return { error: "This alert was already deleted. Reload the page." };
  } catch (error) {
    log("error", "Deleting a service alert failed.", { error });
    return { error: "The alert could not be deleted. Try again." };
  }

  refreshBanner();
  redirect("/admin/alerts?saved=deleted");
}
