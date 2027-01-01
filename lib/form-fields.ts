// Checks that several admin forms share: links, plain text and row IDs, and reading a text field. Used by the public pages,
// the admin forms and their server actions, so it must stay free of server-only imports.

/**
 * An https:// address of up to `max` characters, with a host, no user name or password and no
 * spaces or control characters, in normalized form, or null.
 */
export function validHttpsUrl(value: string, max: number) {
  if (!/^https:\/\//i.test(value) || value.length > max || /\s/.test(value) || hasAnyControlCharacter(value)) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return null;
  return url.href.length <= max ? url.href : null;
}

/**
 * Whether text has a control character (C0, DEL or C1) other than tab, line feed and carriage
 * return, which a field either allows or turns into spaces.
 */
export function hasControlCharacter(value: string) {
  return /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/.test(value);
}

/**
 * Whether text has any control character (C0, DEL or C1), tab, line feed and carriage return
 * included: the check for a single-line field that keeps what it's given, such as a title.
 */
export function hasAnyControlCharacter(value: string) {
  return /[\u0000-\u001f\u007f-\u009f]/.test(value);
}

/** An ID as URLs and forms carry a bigint key: a positive whole number. */
export function isPositiveBigintId(value: unknown): value is string {
  return typeof value === "string" && /^[1-9]\d{0,17}$/.test(value);
}

/** A form's text field, or "" when it's missing or a file. */
export function formValue(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}
