// The admin's per-browser preference cookies: the admin menu's collapsed rail (admin-menu-state.ts)
// and each table's column view (table-view-state.ts). Both are limited to /admin, kept for a year
// and hold no personal data. The server reads them with next/headers' cookies(); the browser reads
// and writes them with these.

/** A year: a preference, not a secret. */
export const PREFERENCE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/**
 * The cookie to write for a preference: kept for a year, or removed when `value` is "" (the
 * default). Only the admin pages need it. Lax like the session cookie, and Secure whenever the site
 * is served over HTTPS.
 */
export function preferenceCookie(name: string, value: string, secure: boolean) {
  return `${name}=${value}; Path=/admin; Max-Age=${value ? PREFERENCE_COOKIE_MAX_AGE : 0}; SameSite=Lax${secure ? "; Secure" : ""}`;
}

/** A preference cookie's value in the browser, or null when there's none (or scripts can't see it). */
export function readPreferenceCookie(name: string) {
  for (const part of document.cookie.split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) {
      try {
        return decodeURIComponent(value.join("="));
      } catch {
        return "";
      }
    }
  }
  return null;
}
