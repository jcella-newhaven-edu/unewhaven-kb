import { parseCalendarDate } from "@/lib/date-format";

/**
 * The day the accessibility statement was last reviewed, as "YYYY-MM-DD". Update it after each
 * review of the wording. The wording is still a draft until the University's accessibility office
 * signs it off; update this to that day when it does. Null would leave the review date off the page.
 */
export const LAST_REVIEWED: string | null = "2026-12-23";

/**
 * The date a "YYYY-MM-DD" review day names, at midnight UTC, or null if it isn't one, including
 * impossible days such as February 31, which Date would otherwise roll into March.
 */
export function reviewDate(day: string | null): Date | null {
  return day ? parseCalendarDate(day) : null;
}
