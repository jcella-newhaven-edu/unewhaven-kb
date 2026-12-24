"use server";

import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { readAdminSession, type AdminSession } from "@/lib/admin/auth";
import { isAlertId, SITE_ALERTS_TAG } from "@/lib/data/site-alerts";
import { log } from "@/lib/log";
import { queryRows } from "@/lib/postgres";
import { parseSiteAlertForm, type SiteAlertFieldErrors } from "@/lib/site-alerts";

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
    await queryRows(
      `INSERT INTO site_alerts (severity, message, link_url, link_text, starts_at, ends_at, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $7)`,
      [severity, message, linkUrl, linkText, startsAt, endsAt, access.session.id],
    );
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
  const { severity, message, linkUrl, linkText, startsAt, endsAt } = parsed.data;

  try {
    const rows = await queryRows(
      `UPDATE site_alerts
       SET severity = $3, message = $4, link_url = $5, link_text = $6, starts_at = $7, ends_at = $8,
           updated_by = $9, updated_at = statement_timestamp()
       WHERE id = $1 AND xmin::text = $2
       RETURNING 1`,
      [id, updatedToken, severity, message, linkUrl, linkText, startsAt, endsAt, access.session.id],
    );
    if (rows.length !== 1) return staleAlert;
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
    const rows = await queryRows(
      `UPDATE site_alerts
       SET ends_at = statement_timestamp(), updated_by = $2, updated_at = statement_timestamp()
       WHERE id = $1 AND starts_at < statement_timestamp() AND ends_at > statement_timestamp()
       RETURNING 1`,
      [id, access.session.id],
    );
    if (rows.length !== 1) return { error: "This alert isn't showing now. Reload the page to see its current state." };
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
    const rows = await queryRows("DELETE FROM site_alerts WHERE id = $1 RETURNING 1", [id]);
    if (rows.length !== 1) return { error: "This alert was already deleted. Reload the page." };
  } catch (error) {
    log("error", "Deleting a service alert failed.", { error });
    return { error: "The alert could not be deleted. Try again." };
  }

  refreshBanner();
  redirect("/admin/alerts?saved=deleted");
}
