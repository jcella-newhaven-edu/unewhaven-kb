import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from "next/constants";
import { afterEach, describe, expect, it, vi } from "vitest";
import nextConfig from "@/next.config";
import { buildLabel, buildNumber, commitUrl, formatBuildTime, getBuildInfo, shortCommit } from "@/lib/build-info";
import { normalizeCommit, parseBuildTime, readGitCommit, resolveBuildInfo } from "@/lib/resolve-build-info";

const sha = "0123456789abcdef0123456789abcdef01234567";
const otherSha = "fedcba9876543210fedcba9876543210fedcba98";
const gitSha = "1111111111111111111111111111111111111111";
const now = () => new Date("2026-12-23T15:42:31.250Z");

function resolve(env: Record<string, string | undefined>, gitCommit: () => string | null = () => gitSha) {
  const warn = vi.fn();
  const info = resolveBuildInfo({ version: "1.2.3", env, now, gitCommit, warn });
  return { info, warn };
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
    expect(resolve({}).info).toEqual({ version: "1.2.3", time: "2026-12-23T15:42:31.250Z", commit: gitSha });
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

  it("returns the development marker without reading the clock, git or BUILD_TIME", () => {
    const gitCommit = vi.fn(() => gitSha);
    const clock = vi.fn(now);
    const info = resolveBuildInfo({ version: "1.2.3", development: true, env: { BUILD_TIME: "bad", BUILD_COMMIT: sha }, now: clock, gitCommit });
    expect(info).toEqual({ version: "1.2.3", time: "", commit: "" });
    expect(gitCommit).not.toHaveBeenCalled();
    expect(clock).not.toHaveBeenCalled();
  });
});

describe("normalizeCommit and parseBuildTime", () => {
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

describe("readGitCommit", () => {
  it("returns null without running git when there is no .git", () => {
    const dir = mkdtempSync(join(tmpdir(), "kb-build-info-"));
    try {
      expect(readGitCommit(dir)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("returns null instead of throwing when git is not installed", () => {
    const dir = mkdtempSync(join(tmpdir(), "kb-build-info-"));
    mkdirSync(join(dir, ".git"));
    vi.stubEnv("PATH", join(dir, "no-such-bin"));
    try {
      expect(readGitCommit(dir)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("next.config.ts", () => {
  it("passes the build's values to the app at build time", () => {
    vi.stubEnv("BUILD_COMMIT", sha);
    vi.stubEnv("BUILD_TIME", "2026-12-23T15:42:00Z");
    const { env } = nextConfig(PHASE_PRODUCTION_BUILD);
    expect(env).toEqual({ KB_VERSION: expect.stringMatching(/^\d+\.\d+\.\d+/), KB_BUILD_TIME: "2026-12-23T15:42:00.000Z", KB_BUILD_COMMIT: sha });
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
    expect(nextConfig(PHASE_DEVELOPMENT_SERVER).env).toMatchObject({ KB_BUILD_TIME: "", KB_BUILD_COMMIT: "" });
  });
});

describe("build info formatting", () => {
  it("formats the build number as YYYYMMDD.HHMM in UTC", () => {
    expect(buildNumber(new Date("2026-12-23T15:42:59Z"))).toBe("20261223.1542");
    // 11:30 PM in New York on New Year's Eve is already the next year in UTC.
    expect(buildNumber(new Date("2026-12-31T23:30:00-05:00"))).toBe("20270101.0430");
    expect(buildNumber(new Date("2027-01-01T00:05:00+01:00"))).toBe("20261231.2305");
  });

  it("shortens the commit to 7 characters and links the full hash", () => {
    expect(shortCommit(sha)).toBe("0123456");
    expect(commitUrl(sha)).toBe(`https://github.com/jcella-newhaven-edu/unewhaven-kb/commit/${sha}`);
  });

  it("formats the build time in UTC", () => {
    expect(formatBuildTime(new Date("2026-12-23T15:42:00Z"))).toMatch(/^Dec 23, 2026, 3:42\sPM UTC$/);
  });

  it("labels a build with and without a commit, and a development server", () => {
    const time = new Date("2026-12-23T15:42:00Z");
    expect(buildLabel({ version: "0.1.0", time, commit: sha })).toBe("v0.1.0 · build 20261223.1542 (0123456)");
    expect(buildLabel({ version: "0.1.0", time, commit: null })).toBe("v0.1.0 · build 20261223.1542");
    expect(buildLabel({ version: "0.1.0", time: null, commit: null })).toBe("v0.1.0 · development");
  });

  it("reads the inlined values", () => {
    vi.stubEnv("KB_VERSION", "0.1.0");
    vi.stubEnv("KB_BUILD_TIME", "2026-12-23T15:42:00.000Z");
    vi.stubEnv("KB_BUILD_COMMIT", "");
    expect(getBuildInfo()).toEqual({ version: "0.1.0", time: new Date("2026-12-23T15:42:00Z"), commit: null });
    vi.stubEnv("KB_BUILD_TIME", "");
    expect(getBuildInfo().time).toBeNull();
  });
});
