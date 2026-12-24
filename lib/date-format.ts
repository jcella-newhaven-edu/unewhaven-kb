// Shared date formatters. Dates are shown in UTC so server and browser render the same text.

// For example "Dec 23, 2026".
export const shortDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

// For example "Dec 23, 2026, 3:42 PM". Callers add " UTC" where it is shown.
export const dateTime = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});
