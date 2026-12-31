// Shared date formatters, and conversion to and from the admin forms' date and time values. Each
// uses a fixed time zone, never the server's or the browser's, so server and browser render the
// same text.

/**
 * The university is in Connecticut. Admin pages show times in this zone, with its abbreviation,
 * and admins enter service alert times in it.
 */
export const SITE_TIME_ZONE = "America/New_York";

// For example "Dec 23, 2026". In UTC, which suits calendar dates stored without a time, such as
// review due dates, changelog dates and UTC day counts: "2026-12-23" stays Dec 23 everywhere.
export const shortDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

// For example "Dec 23, 2026": the day a moment fell on in Connecticut.
export const siteDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: SITE_TIME_ZONE,
});

const siteDateTime = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: SITE_TIME_ZONE });
const siteDateTimeSeconds = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "medium", timeZone: SITE_TIME_ZONE });
const siteZoneName = new Intl.DateTimeFormat("en-US", { timeZone: SITE_TIME_ZONE, timeZoneName: "short" });

// Browsers and Node can ship different ICU data: Chrome puts a narrow no-break space (U+202F)
// before "AM" where Node may put a plain space, and some versions use U+00A0. Times rendered on
// the server and again in the browser must match exactly, or React reports a hydration error, so
// every such space becomes a plain one. Times keep from wrapping with CSS instead (see SiteTime).
function plainSpaces(text: string) {
  return text.replace(/[\u00a0\u202f]/g, " ");
}

/**
 * A moment in Connecticut time with its zone, for example "Dec 24, 2026, 9:30 AM EST", or
 * "Dec 24, 2026, 9:30:15 AM EST" with seconds. The one format for times on admin pages. Its
 * spaces are always plain spaces, so the server and the browser give the same text.
 */
export function formatSiteTime(date: Date, { seconds = false } = {}) {
  const time = plainSpaces((seconds ? siteDateTimeSeconds : siteDateTime).format(date));
  const zone = siteZoneName.formatToParts(date).find(({ type }) => type === "timeZoneName")?.value;
  return zone ? `${time} ${zone}` : time;
}

/**
 * formatSiteTime split into the day and the time, for example "Dec 24, 2026," and "9:30 AM EST",
 * so a narrow column can wrap between them but never inside the time.
 */
export function siteTimeParts(date: Date, options: { seconds?: boolean } = {}) {
  const text = formatSiteTime(date, options);
  const split = text.lastIndexOf(", ");
  return split < 0 ? { day: "", time: text } : { day: text.slice(0, split + 1), time: text.slice(split + 2) };
}

const siteDayParts = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: SITE_TIME_ZONE,
});

// Calendar dates stored without a time, such as "2026-12-23" -------------------------------------

const calendarDatePattern = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * The day a "YYYY-MM-DD" value names, as midnight UTC, or null if it isn't a real day between
 * `minYear` and `maxYear`, such as February 31, which Date would otherwise roll into March.
 * lib/changelog.ts keeps its own check, since Node runs that file directly and it imports nothing.
 */
export function parseCalendarDate(value: string, { minYear = 1, maxYear = 9999 } = {}): Date | null {
  const match = calendarDatePattern.exec(value);
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  if (year < minYear || year > maxYear) return null;
  // setUTCFullYear, unlike Date.UTC, takes years before 100 as they are rather than as 19xx.
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null;
}

/** A "YYYY-MM-DD" day as "Dec 23, 2026", or the value as it is when it isn't a real day. */
export function formatCalendarDate(value: string) {
  const date = parseCalendarDate(value);
  return date ? shortDate.format(date) : value;
}

/**
 * The calendar day a moment falls on in Connecticut, as "YYYY-MM-DD", so it compares directly
 * with calendar dates stored without a time, such as review due dates. Midnight is Connecticut's,
 * not the server's: production servers run in UTC.
 */
export function siteDay(date: Date) {
  const parts = Object.fromEntries(siteDayParts.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

// Converting to and from datetime-local values ---------------------------------------------------
// The admin forms' date and time fields hold the site's wall-clock time, such as "2026-12-24T09:30".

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

/**
 * `stored`, if the form showed it and it came back unchanged, otherwise `submitted`. The form keeps
 * only minutes, so an untouched start such as "now" at 09:31:27 would otherwise come back as 09:31.
 */
export function keepUnchangedTime(stored: Date, submitted: Date, timeZone = SITE_TIME_ZONE) {
  return dateToWallTime(stored, timeZone) === dateToWallTime(submitted, timeZone) ? stored : submitted;
}
