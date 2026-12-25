// Shared date formatters. Each uses a fixed time zone, never the server's or the browser's, so
// server and browser render the same text.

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

/**
 * The calendar day a moment falls on in Connecticut, as "YYYY-MM-DD", so it compares directly
 * with calendar dates stored without a time, such as review due dates. Midnight is Connecticut's,
 * not the server's: production servers run in UTC.
 */
export function siteDay(date: Date) {
  const parts = Object.fromEntries(siteDayParts.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
