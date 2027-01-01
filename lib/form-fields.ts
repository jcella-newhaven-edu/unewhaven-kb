// Checks that several admin forms share: links, plain text and row IDs, and reading a form field. Used by the public pages,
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

/**
 * The one way a server action reads a single form field: its text when it's sent exactly once, or
 * null when it's sent more than once or as a file. A missing field is null too, or "" when it's
 * `optional`. Each caller refuses null with the message it gives for a bad value in that field.
 * FormData holds only well-formed text, so the fields' own checks look for NUL and other control
 * characters.
 */
export function formField(form: FormData, name: string, { optional = false } = {}): string | null {
  const values = form.getAll(name);
  if (optional && values.length === 0) return "";
  return values.length === 1 && typeof values[0] === "string" ? values[0] : null;
}
