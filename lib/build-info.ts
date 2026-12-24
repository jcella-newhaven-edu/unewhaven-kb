import "server-only";
import type { ChangelogRelease } from "@/lib/changelog";
import type { BuildInfo } from "@/lib/build-label";

// next.config.ts sets these in `env`, and Next.js replaces each `process.env.KB_*` below with
// the value from `next build`. Runtime environment variables cannot change them. This module is
// server-only so the values are inlined into server code only, never into browser bundles.
export function getBuildInfo(): BuildInfo {
  // Keep each read as a literal process.env.KB_* so Next.js can inline it.
  const version = process.env.KB_VERSION ?? "";
  const number = Number(process.env.KB_BUILD_NUMBER || NaN);
  const time = process.env.KB_BUILD_TIME ? new Date(process.env.KB_BUILD_TIME) : null;
  const commit = process.env.KB_BUILD_COMMIT || null;
  return {
    version,
    number: Number.isSafeInteger(number) && number > 0 ? number : null,
    time: time && !Number.isNaN(time.getTime()) ? time : null,
    commit,
  };
}

// CHANGELOG.md as parsed and checked by next.config.ts at build time.
export function getChangelog(): ChangelogRelease[] {
  const json = process.env.KB_CHANGELOG;
  return json ? (JSON.parse(json) as ChangelogRelease[]) : [];
}
