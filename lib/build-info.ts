// next.config.ts sets these in `env`, and Next.js replaces each `process.env.KB_*` below with
// the value from `next build`. Runtime environment variables cannot change them.
export type BuildInfo = {
  version: string;
  // Null under `next dev`.
  time: Date | null;
  commit: string | null;
};

export const REPOSITORY_URL = "https://github.com/jcella-newhaven-edu/unewhaven-kb";

export function getBuildInfo(): BuildInfo {
  // Keep each read as a literal process.env.KB_* so Next.js can inline it.
  const version = process.env.KB_VERSION ?? "";
  const time = process.env.KB_BUILD_TIME ? new Date(process.env.KB_BUILD_TIME) : null;
  const commit = process.env.KB_BUILD_COMMIT || null;
  return { version, time: time && !Number.isNaN(time.getTime()) ? time : null, commit };
}

const pad = (value: number) => String(value).padStart(2, "0");

// YYYYMMDD.HHMM in UTC.
export function buildNumber(time: Date): string {
  return `${time.getUTCFullYear()}${pad(time.getUTCMonth() + 1)}${pad(time.getUTCDate())}.${pad(time.getUTCHours())}${pad(time.getUTCMinutes())}`;
}

export function shortCommit(commit: string): string {
  return commit.slice(0, 7);
}

export function commitUrl(commit: string): string {
  return `${REPOSITORY_URL}/commit/${commit}`;
}

const readableTime = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  dateStyle: "medium",
  timeStyle: "short",
});

// For example "Dec 23, 2026, 3:42 PM UTC".
export function formatBuildTime(time: Date): string {
  return `${readableTime.format(time)} UTC`;
}

// For example "v0.1.0 · build 20261223.1542 (b849198)", or "v0.1.0 · development".
export function buildLabel({ version, time, commit }: BuildInfo): string {
  const parts = version ? [`v${version}`] : [];
  if (!time) {
    parts.push("development");
  } else {
    parts.push(commit ? `build ${buildNumber(time)} (${shortCommit(commit)})` : `build ${buildNumber(time)}`);
  }
  return parts.join(" · ");
}
