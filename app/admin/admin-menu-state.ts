// Whether the admin menu is collapsed to its icon rail, from 64rem wide. Kept apart from the
// components so the server can read it before the first render and the browser can write it, and
// so it can be tested on its own.
//
// The choice is kept per browser in one small cookie, `kb-admin-menu=collapsed`, limited to /admin
// and kept for a year. It holds no personal data. Expanded is the default and has no cookie, and any
// other value is read as expanded.

export const ADMIN_MENU_COOKIE = "kb-admin-menu";
const COLLAPSED = "collapsed";
/** A year: it's a preference, not a secret. */
export const ADMIN_MENU_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** True only for the collapsed value; anything else, missing or unknown, is the expanded menu. */
export function parseAdminMenuCookie(value: string | null | undefined) {
  return value === COLLAPSED;
}

/**
 * The cookie to write for a choice. Collapsed keeps `collapsed` for a year; expanded, the default,
 * removes the cookie. Lax like the session cookie, and Secure whenever the site is served over HTTPS.
 */
export function serializeAdminMenuCookie(collapsed: boolean, secure: boolean) {
  const attributes = `; Path=/admin; Max-Age=${collapsed ? ADMIN_MENU_COOKIE_MAX_AGE : 0}; SameSite=Lax${secure ? "; Secure" : ""}`;
  return `${ADMIN_MENU_COOKIE}=${collapsed ? COLLAPSED : ""}${attributes}`;
}

/** Initials for the collapsed menu's account badge: the first letters of the first and last words. */
export function initialsOf(name: string) {
  const words = name.trim().split(/\s+/).filter((word) => /\p{L}/u.test(word));
  if (words.length === 0) return "";
  const first = (word: string) => Array.from(word.replace(/^[^\p{L}]+/u, ""))[0] ?? "";
  const letters = words.length === 1 ? first(words[0]) : first(words[0]) + first(words[words.length - 1]);
  return letters.toLocaleUpperCase();
}
