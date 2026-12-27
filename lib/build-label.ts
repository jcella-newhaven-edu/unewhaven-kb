import { formatSiteTime, shortDate } from "@/lib/date-format";

// Formatting for the version and build shown on admin pages. Safe to use in client components:
// it reads no build values itself; lib/build-info.ts does that on the server.
export type BuildInfo = {
  version: string;
  // The commit count, or null when unknown or under `next dev`.
  number: number | null;
  // Null under `next dev`.
  time: Date | null;
  commit: string | null;
};

const REPOSITORY_URL = "https://github.com/jcella-newhaven-edu/unewhaven-kb";
export const RELEASES_URL = `${REPOSITORY_URL}/releases`;
export const VERSION_HISTORY_PATH = "/admin/versions";

export function shortCommit(commit: string): string {
  return commit.slice(0, 7);
}

export function commitUrl(commit: string): string {
  return `${REPOSITORY_URL}/commit/${commit}`;
}

// CHANGELOG.md as the build's commit has it, which always exists. A release tag would 404 on dev
// builds: the Release workflow tags a version only once it reaches main. Without a commit, the
// dev branch, where every version is written up before it is released.
export function changelogUrl(commit: string | null): string {
  return `${REPOSITORY_URL}/blob/${commit ?? "dev"}/CHANGELOG.md`;
}

// A link from CHANGELOG.md as the admin pages render it. Root-relative paths such as /admin/versions
// are app pages. Other relative links, such as docs/setup.md or #unreleased, resolve against
// CHANGELOG.md on GitHub, as they do there; on an admin page they would land under /admin.
export function changelogHref(href: string): string {
  if (/^[a-z][a-z\d+.-]*:/i.test(href) || (href.startsWith("/") && !href.startsWith("//"))) return href;
  return new URL(href, changelogUrl(null)).href;
}

// The anchor of a version on the version history page, such as "v0.1.0" or "unreleased".
export function versionAnchor(version: string): string {
  return version === "Unreleased" ? "unreleased" : `v${version}`;
}

// For example "Dec 23, 2026, 10:42 AM EST", like every other time on admin pages.
export function formatBuildTime(time: Date): string {
  return formatSiteTime(time);
}

// A changelog date such as 2026-12-23 as "Dec 23, 2026".
export function formatReleaseDate(date: string): string {
  return shortDate.format(new Date(`${date}T00:00:00Z`));
}

// "v0.1.0 (build 64)"; "v0.1.0 (098fbd5)" without a build number; "v0.1.0" with neither;
// "v0.1.0 (development)" under `next dev`.
export function buildLabel({ version, number, time, commit }: BuildInfo): string {
  const detail = !time ? "development" : number ? `build ${number}` : commit ? shortCommit(commit) : "";
  const name = version ? `v${version}` : "Unknown version";
  return detail ? `${name} (${detail})` : name;
}
