// Service alert banners: severities, form validation and which alerts show. Shared by the public
// banner, the admin pages and their server actions, so it must stay free of server-only imports.

import { wallTimeToDate } from "@/lib/date-format";

export const alertSeverities = [
  { id: "outage", label: "Outage" },
  { id: "warning", label: "Warning" },
  { id: "info", label: "Notice" },
] as const;

export type AlertSeverity = (typeof alertSeverities)[number]["id"];

export function isAlertSeverity(value: unknown): value is AlertSeverity {
  return alertSeverities.some(({ id }) => id === value);
}

export function severityLabel(severity: AlertSeverity) {
  return alertSeverities.find(({ id }) => id === severity)?.label ?? severity;
}

export type SiteAlert = {
  id: string;
  severity: AlertSeverity;
  message: string;
  linkUrl: string | null;
  linkText: string | null;
  startsAt: Date;
  endsAt: Date;
};

export const ALERT_MESSAGE_MAX = 300;
export const ALERT_LINK_TEXT_MAX = 80;
export const ALERT_LINK_URL_MAX = 2000;
/** At most this many alerts show at once, the most severe first. */
export const ALERT_MAX_SHOWN = 3;
/** An alert can end at most this many days from now, which catches a mistyped year. */
export const ALERT_MAX_DAYS_AHEAD = 366;
/** Text for an alert link that has no text of its own. */
export const ALERT_DEFAULT_LINK_TEXT = "More information";

const severityRank: Record<AlertSeverity, number> = { outage: 0, warning: 1, info: 2 };

/**
 * The alerts to show at `now` (starts_at <= now < ends_at), most severe first, then the most
 * recently started, and at most ALERT_MAX_SHOWN of them.
 */
export function activeSiteAlerts<Alert extends Pick<SiteAlert, "severity" | "startsAt" | "endsAt">>(alerts: Alert[], now: Date) {
  const time = now.getTime();
  return alerts
    .filter(({ startsAt, endsAt }) => startsAt.getTime() <= time && time < endsAt.getTime())
    .sort((left, right) => severityRank[left.severity] - severityRank[right.severity]
      || right.startsAt.getTime() - left.startsAt.getTime())
    .slice(0, ALERT_MAX_SHOWN);
}

/** What the public banner shows of an alert: no times, authors or other details. */
export type BannerAlert = Pick<SiteAlert, "id" | "severity" | "message" | "linkUrl" | "linkText">;

/**
 * The alerts the banner shows at `now`, as activeSiteAlerts() picks and orders them, with only the
 * fields the banner needs. The server render and GET /api/site-alerts both use this, so neither
 * can show a scheduled or ended alert, or send more than the banner displays. A link that
 * validAlertLink() refuses, which the table's looser check can let in, is left out with its text,
 * so the alert still shows, the same way in the page and in the browser's later checks.
 */
export function bannerAlerts(alerts: SiteAlert[], now: Date): BannerAlert[] {
  return activeSiteAlerts(alerts, now).map(({ id, severity, message, linkUrl, linkText }) => {
    const link = linkUrl === null ? null : validAlertLink(linkUrl);
    return { id, severity, message, linkUrl: link, linkText: link ? linkText : null };
  });
}

function isBannerAlert(value: unknown): value is BannerAlert {
  if (typeof value !== "object" || value === null) return false;
  const { id, severity, message, linkUrl, linkText } = value as Record<string, unknown>;
  return typeof id === "string" && isAlertSeverity(severity) && typeof message === "string"
    && (linkUrl === null || (typeof linkUrl === "string" && validAlertLink(linkUrl) !== null))
    && (linkText === null || typeof linkText === "string");
}

/**
 * The alerts in a GET /api/site-alerts response, or null if it isn't one. An entry that isn't a
 * valid alert, such as one with a link that isn't https://, is left out; the others still show.
 */
export function parseBannerAlerts(body: unknown): BannerAlert[] | null {
  const alerts = typeof body === "object" && body !== null ? (body as { alerts?: unknown }).alerts : undefined;
  if (!Array.isArray(alerts) || alerts.length > ALERT_MAX_SHOWN) return null;
  return alerts.filter(isBannerAlert).map(({ id, severity, message, linkUrl, linkText }) => ({
    id, severity, message, linkUrl, linkText,
  }));
}

export type AlertStatus = "active" | "scheduled" | "ended";

export function alertStatus({ startsAt, endsAt }: Pick<SiteAlert, "startsAt" | "endsAt">, now: Date): AlertStatus {
  if (endsAt.getTime() <= now.getTime()) return "ended";
  return startsAt.getTime() > now.getTime() ? "scheduled" : "active";
}

/**
 * The alerts by their status at `now`, in the order the admin list shows them: active and
 * scheduled alerts by start time, ended ones the most recently ended first, ties by ID.
 */
export function alertsByStatus<Alert extends Pick<SiteAlert, "id" | "startsAt" | "endsAt">>(
  alerts: Alert[],
  now: Date,
): Record<AlertStatus, Alert[]> {
  const byStatus: Record<AlertStatus, Alert[]> = { active: [], scheduled: [], ended: [] };
  for (const alert of alerts) byStatus[alertStatus(alert, now)].push(alert);
  const byId = (left: Alert, right: Alert) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
  const byStart = (left: Alert, right: Alert) => left.startsAt.getTime() - right.startsAt.getTime() || byId(left, right);
  byStatus.active.sort(byStart);
  byStatus.scheduled.sort(byStart);
  byStatus.ended.sort((left, right) => right.endsAt.getTime() - left.endsAt.getTime() || byId(left, right));
  return byStatus;
}

// Form validation ------------------------------------------------------------------------------------

export type SiteAlertFields = Omit<SiteAlert, "id">;
export type SiteAlertFieldErrors = Partial<Record<"severity" | "message" | "linkUrl" | "linkText" | "startsAt" | "endsAt", string>>;

function formText(form: FormData, name: string) {
  const values = form.getAll(name);
  if (values.length === 0) return "";
  return values.length === 1 && typeof values[0] === "string" && values[0].isWellFormed() ? values[0] : null;
}

// Control characters other than tab, line feed and carriage return, which become spaces.
const controlCharacter = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/;

/** Plain text on one line: runs of whitespace, line breaks included, become one space. */
function singleLine(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

/** An https:// address with a host and no user name or password, in normalized form, or null. */
export function validAlertLink(value: string) {
  if (!/^https:\/\//i.test(value) || value.length > ALERT_LINK_URL_MAX || /\s/.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return null;
  return url.href.length <= ALERT_LINK_URL_MAX ? url.href : null;
}

/**
 * Reads and checks the alert form. An empty start time means now. The end must be after the start,
 * in the future, and no more than ALERT_MAX_DAYS_AHEAD days away.
 */
export function parseSiteAlertForm(form: FormData, now: Date):
  { data: SiteAlertFields } | { fieldErrors: SiteAlertFieldErrors } {
  const fieldErrors: SiteAlertFieldErrors = {};
  const severity = formText(form, "severity");
  const rawMessage = formText(form, "message");
  const rawLinkUrl = formText(form, "linkUrl");
  const rawLinkText = formText(form, "linkText");
  const rawStartsAt = formText(form, "startsAt")?.trim();
  const rawEndsAt = formText(form, "endsAt")?.trim();

  if (!isAlertSeverity(severity)) fieldErrors.severity = "Choose outage, warning or notice.";

  const message = rawMessage === null ? null : singleLine(rawMessage);
  if (!message || controlCharacter.test(message) || message.length > ALERT_MESSAGE_MAX) {
    fieldErrors.message = `Enter a message of 1 to ${ALERT_MESSAGE_MAX} characters.`;
  }

  const linkInput = rawLinkUrl?.trim() ?? null;
  const linkUrl = linkInput ? validAlertLink(linkInput) : null;
  if (linkInput === null || (linkInput && !linkUrl)) {
    fieldErrors.linkUrl = "Enter a full address that starts with https://, or leave it empty.";
  }

  const linkText = rawLinkText === null ? null : singleLine(rawLinkText);
  if (linkText === null || controlCharacter.test(linkText) || linkText.length > ALERT_LINK_TEXT_MAX) {
    fieldErrors.linkText = `Use ${ALERT_LINK_TEXT_MAX} characters or fewer for the link text.`;
  } else if (linkText && !linkInput) {
    fieldErrors.linkText = "Add a link address for this text, or leave the text empty.";
  }

  const startsAt = rawStartsAt ? wallTimeToDate(rawStartsAt) : rawStartsAt === "" ? now : null;
  if (!startsAt) fieldErrors.startsAt = "Enter a valid start date and time, or leave it empty to start now.";

  const endsAt = rawEndsAt ? wallTimeToDate(rawEndsAt) : null;
  if (!endsAt) {
    fieldErrors.endsAt = "Enter a valid end date and time.";
  } else if (endsAt.getTime() <= now.getTime()) {
    fieldErrors.endsAt = "Choose an end time in the future. To take an alert down now, use End now.";
  } else if (startsAt && endsAt.getTime() <= startsAt.getTime()) {
    fieldErrors.endsAt = "Choose an end time after the start time.";
  } else if (endsAt.getTime() > now.getTime() + ALERT_MAX_DAYS_AHEAD * 86_400_000) {
    fieldErrors.endsAt = `Choose an end time within ${ALERT_MAX_DAYS_AHEAD} days.`;
  }

  if (Object.keys(fieldErrors).length > 0 || !isAlertSeverity(severity) || !message || !startsAt || !endsAt) {
    return { fieldErrors };
  }
  return {
    data: { severity, message, linkUrl, linkText: linkUrl && linkText ? linkText : null, startsAt, endsAt },
  };
}
