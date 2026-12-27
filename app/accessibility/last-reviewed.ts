/**
 * The day the accessibility statement was last reviewed, as "YYYY-MM-DD". Update it after each
 * review of the wording. The wording is still a draft until the University's accessibility office
 * signs it off; update this to that day when it does. Null would leave the review date off the page.
 */
export const LAST_REVIEWED: string | null = "2026-12-23";

/**
 * The date a "YYYY-MM-DD" review day names, at noon UTC, or null if it isn't one, including
 * impossible days such as February 31, which Date would otherwise roll into March.
 */
export function reviewDate(day: string | null): Date | null {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const date = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day) return null;
  return date;
}
