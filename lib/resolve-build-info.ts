// Resolves the version, build time and commit once, when next.config.ts loads.
// next.config.ts imports this file directly, so it uses only Node.js built-ins.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

export type ResolvedBuildInfo = {
  version: string;
  // ISO time in UTC, or "" under `next dev`.
  time: string;
  // Full lowercase commit hash, or "" when unknown.
  commit: string;
};

type Env = Record<string, string | undefined>;

const commitPattern = /^[0-9a-f]{7,40}$/i;
const isoTimePattern = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;

export function normalizeCommit(value: string): string | null {
  const commit = value.trim();
  return commitPattern.test(commit) ? commit.toLowerCase() : null;
}

// Accepts ISO times such as 2026-12-23T15:42:00Z or 2026-12-23T10:42-05:00 and returns UTC.
export function parseBuildTime(value: string): string | null {
  const match = isoTimePattern.exec(value.trim());
  if (!match) return null;
  const [, year, month, day] = match.map(Number);
  // Date.parse rolls 2026-02-30 over to March, so check the calendar date separately.
  const calendar = new Date(Date.UTC(year, month - 1, day));
  if (calendar.getUTCMonth() !== month - 1 || calendar.getUTCDate() !== day) return null;
  const time = Date.parse(value.trim());
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

// Returns null if there is no .git (Docker builds) or git is missing or fails.
export function readGitCommit(dir: string = process.cwd()): string | null {
  if (!existsSync(path.join(dir, ".git"))) return null;
  try {
    const output = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 5000,
    });
    return normalizeCommit(output);
  } catch {
    return null;
  }
}

export function resolveBuildInfo({
  version,
  development = false,
  env = process.env,
  now = () => new Date(),
  gitCommit = readGitCommit,
  warn = (message: string) => console.warn(message),
}: {
  version: string;
  development?: boolean;
  env?: Env;
  now?: () => Date;
  gitCommit?: () => string | null;
  warn?: (message: string) => void;
}): ResolvedBuildInfo {
  // `next dev` shows a development marker instead of a build stamp.
  if (development) return { version, time: "", commit: "" };

  let time = now().toISOString();
  if (env.BUILD_TIME?.trim()) {
    const parsed = parseBuildTime(env.BUILD_TIME);
    if (!parsed) {
      throw new Error(`BUILD_TIME must be an ISO 8601 time such as 2026-12-23T15:42:00Z, not "${env.BUILD_TIME}".`);
    }
    time = parsed;
  }

  return { version, time, commit: resolveCommit(env, gitCommit, warn) ?? "" };
}

function resolveCommit(env: Env, gitCommit: () => string | null, warn: (message: string) => void): string | null {
  for (const name of ["BUILD_COMMIT", "GITHUB_SHA"]) {
    const value = env[name]?.trim();
    if (!value) continue;
    const commit = normalizeCommit(value);
    if (!commit) warn(`Ignoring ${name}="${value}": expected a commit hash of 7 to 40 hex characters.`);
    return commit;
  }
  try {
    return gitCommit();
  } catch {
    return null;
  }
}
