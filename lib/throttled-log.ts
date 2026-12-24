import "server-only";
import { log, type LogFields, type LogLevel } from "@/lib/log";

/** How often a repeated message is logged at most, per process. */
export const LOG_THROTTLE_MS = 60_000;

// On globalThis, because pages and route handlers are bundled separately and each bundle gets its
// own copy of this module: one map per process keeps the limit per process.
const globalForLogs = globalThis as typeof globalThis & {
  knowledgeBaseThrottledLogs?: Map<string, { at: number; skipped: number }>;
};
const lastLogged = (globalForLogs.knowledgeBaseThrottledLogs ??= new Map());

/**
 * Logs a message at most once per LOG_THROTTLE_MS in this process, so a failure that repeats on
 * every request, such as the database being down, logs one line a minute instead of one per page.
 * The next line it logs says how many were skipped. Use it with fixed messages only: each distinct
 * message is remembered.
 */
export function throttledLog(level: LogLevel, message: string, fields: LogFields = {}, now = Date.now()) {
  const last = lastLogged.get(message);
  if (last && now - last.at < LOG_THROTTLE_MS) {
    last.skipped += 1;
    return;
  }
  lastLogged.set(message, { at: now, skipped: 0 });
  log(level, message, last?.skipped ? { ...fields, skipped: last.skipped } : fields);
}

/** Forgets what was logged. For tests. */
export function resetThrottledLogs() {
  lastLogged.clear();
}
