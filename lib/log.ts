import "server-only";
import { getBuildInfo } from "@/lib/build-info";

// Server logs as JSON lines: one object per line on stdout or stderr, which Docker's json-file
// driver keeps and `docker compose logs` shows. Each line carries the version and build number,
// so an error can be matched to the release that logged it.
//
// The logger removes what must never reach a log, whatever a caller passes in:
// - fields whose names suggest secrets or personal data (tokens, secrets, passwords, cookies,
//   sessions, email addresses, authorization codes and state, search queries, request bodies and
//   headers) are replaced with "[redacted]";
// - `path` and `url` fields lose their query string and fragment;
// - inside any text, email addresses, JSON Web Tokens, bearer tokens and sensitive URL
//   parameters (code, state, token, q, ...) are masked.

export type LogLevel = "info" | "warn" | "error";
export type LogFields = Record<string, unknown>;

export const REDACTED = "[redacted]";

const sensitiveKey =
  /token|secret|passw|cookie|authori[sz]ation|session|e-?mail|nonce|verifier|credential|^code$|^state$|^q$|query|search|body|^headers?$/i;
const pathKey = /^(?:path|url|href|location|referr?er)$/i;
const reservedKeys = new Set(["time", "level", "message", "version", "build"]);

// Any run of address characters around an @, so names like o'brien, José or guest UPNs with #EXT#
// are caught whole.
const emailPattern = /[^\s@<>()[\]",;:'][^\s@<>()[\]",;:]*@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu;
const jwtPattern = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g;
const bearerPattern = /\bBearer\s+[^\s"',;]+/gi;
const sensitiveParamPattern =
  /([?&#](?:code|state|session_state|nonce|token|access_token|id_token|refresh_token|client_secret|q)=)[^&#\s"']*/gi;

const maxDepth = 4;
const maxArrayItems = 20;
const maxStringLength = 1000;

/** Masks email addresses, tokens and sensitive URL parameters in free text, and caps its length. */
export function scrubText(text: string): string {
  const scrubbed = text
    .replace(jwtPattern, "[token]")
    .replace(bearerPattern, "Bearer [redacted]")
    .replace(sensitiveParamPattern, "$1[redacted]")
    .replace(emailPattern, "[email]");
  return scrubbed.length > maxStringLength ? `${scrubbed.slice(0, maxStringLength)}…` : scrubbed;
}

/** Drops the query string and fragment from a path or URL, such as "/search?q=x" to "/search". */
export function withoutQuery(path: string): string {
  return path.split(/[?#]/, 1)[0];
}

// Names of the database objects a PostgreSQL error is about. Never its `detail` or `where`, which
// can hold row values.
const databaseNameKeys = ["table", "column", "constraint", "routine"] as const;
const identifierPattern = /^[A-Za-z_][A-Za-z0-9_$]{0,62}$/;

function errorFields(error: Error, depth: number): LogFields {
  const fields: LogFields = { name: error.name, message: scrubText(error.message) };
  const details = error as Error & Partial<Record<"code" | "digest" | (typeof databaseNameKeys)[number], unknown>>;
  const { code, digest } = details;
  // Error codes such as ECONNREFUSED, OAUTH_RESPONSE_BODY_ERROR or a PostgreSQL SQLSTATE such as
  // 23505, never an authorization code.
  if (typeof code === "string" && (/^[A-Z][A-Z0-9_]{1,63}$/.test(code) || /^[0-9A-Z]{5}$/.test(code))) {
    fields.code = code;
  }
  for (const key of databaseNameKeys) {
    const value = details[key];
    if (typeof value === "string" && identifierPattern.test(value)) fields[key] = value;
  }
  if (typeof digest === "string") fields.digest = scrubText(digest);
  if (error.cause instanceof Error && depth < maxDepth) fields.cause = errorFields(error.cause, depth + 1);
  return fields;
}

function clean(value: unknown, depth: number): unknown {
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "string") return scrubText(value);
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (value instanceof Error) return errorFields(value, depth);
  if (typeof value !== "object") return undefined;
  if (depth >= maxDepth) return "[nested]";
  if (Array.isArray(value)) return value.slice(0, maxArrayItems).map((item) => clean(item, depth + 1) ?? null);
  // Leave out URLSearchParams, Headers, Maps and other objects that may hold request data.
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return `[${value.constructor?.name ?? "object"}]`;
  return cleanFields(value as LogFields, depth + 1);
}

function cleanFields(fields: LogFields, depth: number): LogFields {
  const result: LogFields = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    if (sensitiveKey.test(key)) {
      result[key] = REDACTED;
    } else if (pathKey.test(key) && typeof value === "string") {
      result[key] = scrubText(withoutQuery(value));
    } else {
      const cleaned = clean(value, depth);
      if (cleaned !== undefined) result[key] = cleaned;
    }
  }
  return result;
}

/** One log line, without the trailing newline. */
export function formatLogLine(level: LogLevel, message: string, fields: LogFields = {}, now = new Date()): string {
  const { version, number } = getBuildInfo();
  const line: LogFields = {
    time: now.toISOString(),
    level,
    message: scrubText(message),
    version: version || null,
    build: number,
  };
  for (const [key, value] of Object.entries(cleanFields(fields, 0))) {
    if (!reservedKeys.has(key)) line[key] = value;
  }
  return JSON.stringify(line);
}

export function log(level: LogLevel, message: string, fields?: LogFields): void {
  let line: string;
  try {
    line = formatLogLine(level, message, fields);
  } catch {
    // A field that cannot be serialized must not turn a log call into a second error.
    line = formatLogLine(level, message);
  }
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}
