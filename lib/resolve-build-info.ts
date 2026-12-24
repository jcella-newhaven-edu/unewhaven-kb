// Resolves the version, build number, build time and commit once, when next.config.ts loads.
// next.config.ts imports this file directly, so it uses only Node.js built-ins and lib/changelog.ts.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { latestRelease, parseChangelog, type ChangelogRelease } from "./changelog";

export type ResolvedBuildInfo = {
  version: string;
  // The number of commits in the build's history, such as "64", or "" when unknown or under `next dev`.
  number: string;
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

// Accepts a positive whole number such as "64" and returns it without leading zeros.
export function normalizeBuildNumber(value: string): string | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const number = Number(trimmed);
  return number > 0 && Number.isSafeInteger(number) ? String(number) : null;
}

// Runs git in `dir`, or returns null if there is no .git (such as a Docker build context
// without it) or git is missing or fails.
function git(dir: string, args: string[]): string | null {
  if (!existsSync(path.join(dir, ".git"))) return null;
  try {
    return execFileSync("git", args, {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 5000,
    });
  } catch {
    return null;
  }
}

export function readGitCommit(dir: string = process.cwd()): string | null {
  const output = git(dir, ["rev-parse", "HEAD"]);
  return output === null ? null : normalizeCommit(output);
}

// The number of commits reachable from HEAD. A shallow clone has only part of the history,
// so its count would be wrong; return null for it instead.
export function readGitBuildNumber(dir: string = process.cwd()): string | null {
  const shallow = git(dir, ["rev-parse", "--is-shallow-repository"]);
  if (shallow?.trim() !== "false") return null;
  const output = git(dir, ["rev-list", "--count", "HEAD"]);
  return output === null ? null : normalizeBuildNumber(output);
}

// Reads and checks CHANGELOG.md. Throws if it is missing or malformed, which fails the build.
export function readChangelog(dir: string = process.cwd()): ChangelogRelease[] {
  return parseChangelog(readFileSync(path.join(dir, "CHANGELOG.md"), "utf8"));
}

// The version is the newest released version in CHANGELOG.md. package.json should match it:
// the unit tests and the release workflow fail if it doesn't, but a build only warns, so a
// deployment is not blocked by a forgotten package.json bump.
export function resolveVersion({
  changelog,
  packageVersion,
  warn = (message: string) => console.warn(message),
}: {
  changelog: ChangelogRelease[];
  packageVersion: string;
  warn?: (message: string) => void;
}): string {
  const { version } = latestRelease(changelog);
  if (packageVersion !== version) {
    warn(`package.json has version ${packageVersion}, but the newest release in CHANGELOG.md is ${version}. The build uses ${version}; update package.json to match.`);
  }
  return version;
}

export function resolveBuildInfo({
  version,
  development = false,
  env = process.env,
  now = () => new Date(),
  gitCommit = readGitCommit,
  gitBuildNumber = readGitBuildNumber,
  warn = (message: string) => console.warn(message),
}: {
  version: string;
  development?: boolean;
  env?: Env;
  now?: () => Date;
  gitCommit?: () => string | null;
  gitBuildNumber?: () => string | null;
  warn?: (message: string) => void;
}): ResolvedBuildInfo {
  // `next dev` shows a development marker instead of a build stamp.
  if (development) return { version, number: "", time: "", commit: "" };

  let time = now().toISOString();
  if (env.BUILD_TIME?.trim()) {
    const parsed = parseBuildTime(env.BUILD_TIME);
    if (!parsed) {
      throw new Error(`BUILD_TIME must be an ISO 8601 time such as 2026-12-23T15:42:00Z, not "${env.BUILD_TIME}".`);
    }
    time = parsed;
  }

  return {
    version,
    number: resolveBuildNumber(env, gitBuildNumber, warn) ?? "",
    time,
    commit: resolveCommit(env, gitCommit, warn) ?? "",
  };
}

// An invalid BUILD_NUMBER is ignored with a warning, and the count from git is used instead.
function resolveBuildNumber(env: Env, gitBuildNumber: () => string | null, warn: (message: string) => void): string | null {
  const value = env.BUILD_NUMBER?.trim();
  if (value) {
    const number = normalizeBuildNumber(value);
    if (number) return number;
    warn(`Ignoring BUILD_NUMBER="${value}": expected a positive whole number such as 64.`);
  }
  try {
    return gitBuildNumber();
  } catch {
    return null;
  }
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
