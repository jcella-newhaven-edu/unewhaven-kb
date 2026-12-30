/**
 * The screen widths that scripts need, the same values as the breakpoints in app/globals.css
 * (Tailwind's sm and lg, and the site's table), so a layout switched by a class and one switched by
 * a script change at the same width. tests/breakpoints.test.ts checks the two agree.
 */
export const breakpoints = {
  /** Tailwind's sm: the editor's Add tab and Add section show their label, not just an icon. */
  sm: "40rem",
  /** Tailwind's lg: the admin menu becomes the column beside the page. */
  lg: "64rem",
  /** The admin lists switch from phone cards to tables. */
  table: "52rem",
} as const;

/** A media query that matches from the breakpoint up, as Tailwind's lg: and table: variants do. */
export function minWidthQuery(breakpoint: keyof typeof breakpoints) {
  return `(width >= ${breakpoints[breakpoint]})`;
}
