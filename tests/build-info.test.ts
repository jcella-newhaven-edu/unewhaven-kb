import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from "next/constants";
import { afterEach, describe, expect, it, vi } from "vitest";
import nextConfig from "@/next.config";
import { getBuildInfo, getChangelog } from "@/lib/build-info";
import { buildLabel, changelogHref, changelogUrl, commitUrl, formatBuildTime, formatReleaseDate, shortCommit, versionAnchor } from "@/lib/build-label";
import { latestRelease, parseChangelog } from "@/lib/changelog";
import {
  normalizeBuildNumber,
  normalizeCommit,
  parseBuildTime,
  readChangelog,
  readGitBuildNumber,
  readGitCommit,
  resolveBuildInfo,
  resolveVersion,
} from "@/lib/resolve-build-info";

const sha = "0123456789abcdef0123456789abcdef01234567";
const otherSha = "fedcba9876543210fedcba9876543210fedcba98";
const gitSha = "1111111111111111111111111111111111111111";
const now = () => new Date("2026-12-23T15:42:31.250Z");

function resolve(
  env: Record<string, string | undefined>,
  gitCommit: () => string | null = () => gitSha,
  gitBuildNumber: () => string | null = () => "64",
) {
  const warn = vi.fn();
  const info = resolveBuildInfo({ version: "1.2.3", env, now, gitCommit, gitBuildNumber, warn });
  return { info, warn };
}

function tempDir() {
  return mkdtempSync(join(tmpdir(), "kb-build-info-"));
}

// A repository with `count` empty commits, independent of the user's Git configuration.
function gitRepo(count: number) {
  const dir = tempDir();
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args], {
      cwd: dir,
      stdio: ["ignore", "pipe", "ignore"],
      env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
    });
  git("init", "-q");
  for (let i = 1; i <= count; i++) git("commit", "-q", "--allow-empty", "-m", `Commit ${i}`);
  return dir;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("resolveBuildInfo", () => {
  it("uses BUILD_COMMIT before GITHUB_SHA and git", () => {
    expect(resolve({ BUILD_COMMIT: sha, GITHUB_SHA: otherSha }).info.commit).toBe(sha);
  });

  it("uses GITHUB_SHA before git", () => {
    expect(resolve({ GITHUB_SHA: otherSha }).info.commit).toBe(otherSha);
  });

  it("falls back to git and treats empty variables as unset", () => {
    expect(resolve({ BUILD_COMMIT: "", GITHUB_SHA: "  " }).info.commit).toBe(gitSha);
  });

  it("accepts short hashes and normalizes case and whitespace", () => {
    expect(resolve({ BUILD_COMMIT: " ABCDEF0\n" }).info.commit).toBe("abcdef0");
  });

  it.each(["main", "abc123", "0123456789abcdef0123456789abcdef012345678", "g123456"])(
    "treats BUILD_COMMIT=%j as unknown and warns",
    (value) => {
      const { info, warn } = resolve({ BUILD_COMMIT: value, GITHUB_SHA: otherSha });
      expect(info.commit).toBe("");
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("BUILD_COMMIT"));
    },
  );

  it("leaves the commit unknown when git finds nothing or throws", () => {
    expect(resolve({}, () => null).info.commit).toBe("");
    expect(resolve({}, () => { throw new Error("spawn git ENOENT"); }).info.commit).toBe("");
  });

  it("uses the current time when BUILD_TIME is not set", () => {
    expect(resolve({}).info).toEqual({ version: "1.2.3", number: "64", time: "2026-12-23T15:42:31.250Z", commit: gitSha });
  });

  it("uses BUILD_NUMBER before the commit count from git", () => {
    const gitBuildNumber = vi.fn(() => "64");
    expect(resolve({ BUILD_NUMBER: " 012 " }, undefined, gitBuildNumber).info.number).toBe("12");
    expect(gitBuildNumber).not.toHaveBeenCalled();
  });

  it("counts commits with git when BUILD_NUMBER is empty or unset", () => {
    expect(resolve({ BUILD_NUMBER: " " }).info.number).toBe("64");
    expect(resolve({}).info.number).toBe("64");
  });

  it.each(["0", "-3", "1.5", "64a", "build 64", "1e3", "99999999999999999999"])(
    "ignores BUILD_NUMBER=%j with a warning and counts commits instead",
    (value) => {
      const { info, warn } = resolve({ BUILD_NUMBER: value });
      expect(info.number).toBe("64");
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("BUILD_NUMBER"));
    },
  );

  it("leaves the build number unknown when git has no count or throws", () => {
    expect(resolve({}, undefined, () => null).info.number).toBe("");
    expect(resolve({}, undefined, () => { throw new Error("spawn git ENOENT"); }).info.number).toBe("");
  });

  it("uses BUILD_TIME in UTC when it is set", () => {
    expect(resolve({ BUILD_TIME: "2026-12-23T10:42-05:00" }).info.time).toBe("2026-12-23T15:42:00.000Z");
  });

  it.each(["yesterday", "2026-12-23", "2026-12-23 15:42:00Z", "2026-02-30T00:00:00Z", "2026-12-23T25:00:00Z", "1798040520"])(
    "rejects BUILD_TIME=%j",
    (value) => {
      expect(() => resolve({ BUILD_TIME: value })).toThrow(/BUILD_TIME/);
    },
  );

  it("returns the development marker without reading the clock, git or the variables", () => {
    const gitCommit = vi.fn(() => gitSha);
    const gitBuildNumber = vi.fn(() => "64");
    const clock = vi.fn(now);
    const info = resolveBuildInfo({
      version: "1.2.3",
      development: true,
      env: { BUILD_TIME: "bad", BUILD_COMMIT: sha, BUILD_NUMBER: "7" },
      now: clock,
      gitCommit,
      gitBuildNumber,
    });
    expect(info).toEqual({ version: "1.2.3", number: "", time: "", commit: "" });
    expect(gitCommit).not.toHaveBeenCalled();
    expect(gitBuildNumber).not.toHaveBeenCalled();
    expect(clock).not.toHaveBeenCalled();
  });
});

describe("normalizeCommit, normalizeBuildNumber and parseBuildTime", () => {
  it("accepts positive whole numbers", () => {
    expect(normalizeBuildNumber("64")).toBe("64");
    expect(normalizeBuildNumber("0064\n")).toBe("64");
    expect(normalizeBuildNumber("0")).toBeNull();
    expect(normalizeBuildNumber("")).toBeNull();
  });

  it("accepts 7 to 40 hex characters", () => {
    expect(normalizeCommit("abcdef0")).toBe("abcdef0");
    expect(normalizeCommit(sha)).toBe(sha);
    expect(normalizeCommit("abcdef")).toBeNull();
  });

  it("parses ISO times with seconds and fractions", () => {
    expect(parseBuildTime("2026-12-23T15:42:00Z")).toBe("2026-12-23T15:42:00.000Z");
    expect(parseBuildTime("2026-12-23T15:42:00.5+01:00")).toBe("2026-12-23T14:42:00.500Z");
  });
});

describe("reading git", () => {
  it("returns null without running git when there is no .git", () => {
    const dir = tempDir();
    try {
      expect(readGitCommit(dir)).toBeNull();
      expect(readGitBuildNumber(dir)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("returns null instead of throwing when git is not installed", () => {
    const dir = tempDir();
    mkdirSync(join(dir, ".git"));
    vi.stubEnv("PATH", join(dir, "no-such-bin"));
    try {
      expect(readGitCommit(dir)).toBeNull();
      expect(readGitBuildNumber(dir)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("counts the commits reachable from HEAD and reads the commit", () => {
    const dir = gitRepo(3);
    try {
      expect(readGitBuildNumber(dir)).toBe("3");
      expect(readGitCommit(dir)).toMatch(/^[0-9a-f]{40}$/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("has no count for a shallow clone, but still reads its commit", () => {
    const source = gitRepo(3);
    const clone = tempDir();
    try {
      execFileSync("git", ["clone", "-q", "--depth", "1", `file://${source}`, clone], { stdio: "ignore" });
      expect(readGitBuildNumber(clone)).toBeNull();
      expect(readGitCommit(clone)).toBe(readGitCommit(source));
    } finally {
      rmSync(source, { recursive: true, force: true });
      rmSync(clone, { recursive: true, force: true });
    }
  });

  it("has no count for a repository without commits", () => {
    const dir = gitRepo(0);
    try {
      expect(readGitBuildNumber(dir)).toBeNull();
      expect(readGitCommit(dir)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("version", () => {
  const releases = parseChangelog("# Changelog\n\n## [Unreleased]\n\n## [1.2.0] - 2026-12-24\n\n### Added\n\n- x\n");

  it("is the newest release in the changelog", () => {
    const warn = vi.fn();
    expect(resolveVersion({ changelog: releases, packageVersion: "1.2.0", warn })).toBe("1.2.0");
    expect(warn).not.toHaveBeenCalled();
  });

  it("warns, rather than failing the build, when package.json differs", () => {
    const warn = vi.fn();
    expect(resolveVersion({ changelog: releases, packageVersion: "1.1.0", warn })).toBe("1.2.0");
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/package\.json has version 1\.1\.0.*CHANGELOG\.md is 1\.2\.0/));
  });

  it("reads CHANGELOG.md from a directory and fails on a missing or malformed file", () => {
    const dir = tempDir();
    try {
      expect(() => readChangelog(dir)).toThrow(/ENOENT/);
      writeFileSync(join(dir, "CHANGELOG.md"), "# Changelog\n\n## [1.0] - 2026-12-24\n");
      expect(() => readChangelog(dir)).toThrow(/CHANGELOG\.md line 3/);
      writeFileSync(join(dir, "CHANGELOG.md"), "# Changelog\n\n## [1.0.0] - 2026-12-24\n\n### Fixed\n\n- y\n");
      expect(latestRelease(readChangelog(dir)).version).toBe("1.0.0");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("next.config.ts", () => {
  const changelog = parseChangelog(readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8"));

  it("passes the build's values and the changelog to the app at build time", () => {
    vi.stubEnv("BUILD_NUMBER", "64");
    vi.stubEnv("BUILD_COMMIT", sha);
    vi.stubEnv("BUILD_TIME", "2026-12-23T15:42:00Z");
    const { env } = nextConfig(PHASE_PRODUCTION_BUILD);
    expect(env).toEqual({
      KB_VERSION: latestRelease(changelog).version,
      KB_BUILD_NUMBER: "64",
      KB_BUILD_TIME: "2026-12-23T15:42:00.000Z",
      KB_BUILD_COMMIT: sha,
      KB_CHANGELOG: JSON.stringify(changelog),
    });
  });

  it("keeps the first build time for later loads of the config", () => {
    vi.stubEnv("BUILD_COMMIT", sha);
    vi.stubEnv("BUILD_TIME", "");
    const first = nextConfig(PHASE_PRODUCTION_BUILD).env?.KB_BUILD_TIME;
    expect(process.env.BUILD_TIME).toBe(first);
    expect(nextConfig(PHASE_PRODUCTION_BUILD).env?.KB_BUILD_TIME).toBe(first);
  });

  it("marks next dev as a development server", () => {
    vi.stubEnv("BUILD_COMMIT", sha);
    vi.stubEnv("BUILD_NUMBER", "64");
    expect(nextConfig(PHASE_DEVELOPMENT_SERVER).env).toMatchObject({ KB_BUILD_NUMBER: "", KB_BUILD_TIME: "", KB_BUILD_COMMIT: "" });
  });
});

describe("build label", () => {
  const time = new Date("2026-12-23T15:42:00Z");

  it("shows the build number", () => {
    expect(buildLabel({ version: "0.1.0", number: 64, time, commit: sha })).toBe("v0.1.0 (build 64)");
    expect(buildLabel({ version: "0.1.0", number: 64, time, commit: null })).toBe("v0.1.0 (build 64)");
  });

  it("shows the short commit without a build number", () => {
    expect(buildLabel({ version: "0.1.0", number: null, time, commit: sha })).toBe("v0.1.0 (0123456)");
  });

  it("shows just the version with neither", () => {
    expect(buildLabel({ version: "0.1.0", number: null, time, commit: null })).toBe("v0.1.0");
  });

  it("marks a development server", () => {
    expect(buildLabel({ version: "0.1.0", number: null, time: null, commit: null })).toBe("v0.1.0 (development)");
  });
});

describe("build info formatting", () => {
  it("shortens the commit to 7 characters and links the full hash and the build's changelog", () => {
    expect(shortCommit(sha)).toBe("0123456");
    expect(commitUrl(sha)).toBe(`https://github.com/jcella-newhaven-edu/unewhaven-kb/commit/${sha}`);
    // Not the release tag, which exists only once a version reaches main.
    expect(changelogUrl(sha)).toBe(`https://github.com/jcella-newhaven-edu/unewhaven-kb/blob/${sha}/CHANGELOG.md`);
    expect(changelogUrl(null)).toBe("https://github.com/jcella-newhaven-edu/unewhaven-kb/blob/dev/CHANGELOG.md");
  });

  it("sends relative changelog links to the repository, keeping app paths and full addresses", () => {
    const changelog = "https://github.com/jcella-newhaven-edu/unewhaven-kb/blob/dev/";
    expect(changelogHref("docs/setup.md")).toBe(`${changelog}docs/setup.md`);
    expect(changelogHref("./docs/setup.md")).toBe(`${changelog}docs/setup.md`);
    expect(changelogHref("#unreleased")).toBe(`${changelog}CHANGELOG.md#unreleased`);
    expect(changelogHref("/admin/versions#v0.1.0")).toBe("/admin/versions#v0.1.0");
    expect(changelogHref("https://example.com/docs")).toBe("https://example.com/docs");
  });

  it("names the anchor of each version", () => {
    expect(versionAnchor("0.1.0")).toBe("v0.1.0");
    expect(versionAnchor("Unreleased")).toBe("unreleased");
  });

  it("formats build times in Connecticut time and release dates as written", () => {
    expect(formatBuildTime(new Date("2026-12-23T15:42:00Z"))).toMatch(/^Dec 23, 2026, 10:42\sAM EST$/);
    // Midnight UTC is still the previous evening in New York, where the tests run.
    expect(formatReleaseDate("2026-12-23")).toBe("Dec 23, 2026");
  });

  it("reads the inlined values", () => {
    vi.stubEnv("KB_VERSION", "0.1.0");
    vi.stubEnv("KB_BUILD_NUMBER", "64");
    vi.stubEnv("KB_BUILD_TIME", "2026-12-23T15:42:00.000Z");
    vi.stubEnv("KB_BUILD_COMMIT", "");
    expect(getBuildInfo()).toEqual({ version: "0.1.0", number: 64, time: new Date("2026-12-23T15:42:00Z"), commit: null });
    vi.stubEnv("KB_BUILD_NUMBER", "");
    vi.stubEnv("KB_BUILD_TIME", "");
    expect(getBuildInfo()).toMatchObject({ number: null, time: null });
  });

  it("reads the inlined changelog", () => {
    const releases = parseChangelog("# Changelog\n\n## [0.1.0] - 2026-12-23\n\n### Added\n\n- First\n");
    vi.stubEnv("KB_CHANGELOG", JSON.stringify(releases));
    expect(getChangelog()).toEqual(releases);
    vi.stubEnv("KB_CHANGELOG", "");
    expect(getChangelog()).toEqual([]);
  });
});
