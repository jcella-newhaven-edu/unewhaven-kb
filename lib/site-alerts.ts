// Service alert banners: severities, form validation and which alerts show. Shared by the public
// banner, the admin pages and their server actions, so it must stay free of server-only imports.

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

/**
 * Admins enter alert times as wall-clock times in this zone, and the admin pages show them in it.
 * The university is in Connecticut. A fixed zone, rather than the browser's or the server's, means
 * the server and the browser render the same text.
 */
export const SITE_TIME_ZONE = "America/New_York";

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

// Time zone conversion ------------------------------------------------------------------------------

const wallTimePattern = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

function zoneParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((entry) => entry.type === type)?.value);
  return { year: part("year"), month: part("month"), day: part("day"), hour: part("hour"), minute: part("minute"), second: part("second") };
}

/** How far the zone's wall clock is ahead of UTC at `date`, in milliseconds. */
function zoneOffset(date: Date, timeZone: string) {
  const { year, month, day, hour, minute, second } = zoneParts(date, timeZone);
  return Date.UTC(year, month - 1, day, hour, minute, second) - Math.floor(date.getTime() / 1000) * 1000;
}

/**
 * The instant a datetime-local value ("2026-12-24T09:30") names in `timeZone`, or null if it is not
 * a valid date and time. A time skipped by a daylight saving change resolves to a nearby instant.
 */
export function wallTimeToDate(value: string, timeZone = SITE_TIME_ZONE): Date | null {
  const match = wallTimePattern.exec(value);
  if (!match) return null;
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  if (year < 2000 || year > 2999 || month < 1 || month > 12 || hour > 23 || minute > 59) return null;
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  // Date.UTC rolls over invalid days such as February 30, so check the day survived.
  if (new Date(wall).getUTCDate() !== day) return null;
  const first = wall - zoneOffset(new Date(wall), timeZone);
  return new Date(wall - zoneOffset(new Date(first), timeZone));
}

/** A datetime-local value for `date` in `timeZone`, such as "2026-12-24T09:30". */
export function dateToWallTime(date: Date, timeZone = SITE_TIME_ZONE) {
  const { year, month, day, hour, minute } = zoneParts(date, timeZone);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}`;
}

/** For example "Dec 24, 2026, 9:30 AM EST". */
export const alertDateTime = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: SITE_TIME_ZONE,
});

export function formatAlertTime(date: Date) {
  const zone = new Intl.DateTimeFormat("en-US", { timeZone: SITE_TIME_ZONE, timeZoneName: "short" })
    .formatToParts(date).find(({ type }) => type === "timeZoneName")?.value;
  return zone ? `${alertDateTime.format(date)} ${zone}` : alertDateTime.format(date);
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
