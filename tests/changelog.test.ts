import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import packageJson from "@/package.json";
import {
  compareSemver,
  isSafeHref,
  latestRelease,
  parseChangelog,
  parseInline,
  releaseNotesMarkdown,
  unreleasedChanges,
  type Inline,
} from "@/lib/changelog";

const valid = `# Changelog

Notable changes. See [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- A new thing

## [1.1.0] - 2026-12-24

### Added

- Version history page
  - Linked from the version dialog
    - With an anchor per version
  - Lists GitHub releases
- Another
  change on two lines

### Fixed

- Footer spacing

## [1.0.0] - 2026-11-01

### Security

- Safer links

[Unreleased]: https://github.com/example/repo/compare/v1.1.0...HEAD
[1.1.0]: https://github.com/example/repo/releases/tag/v1.1.0
[1.0.0]: https://github.com/example/repo/releases/tag/v1.0.0
`;

const text = (value: string): Inline => ({ type: "text", text: value });

function changelog(sections: string) {
  return `# Changelog\n\n${sections}`;
}

describe("parseChangelog", () => {
  it("parses versions, dates, groups and nested bullets", () => {
    const releases = parseChangelog(valid);
    expect(releases.map(({ version, date }) => [version, date])).toEqual([
      ["Unreleased", null],
      ["1.1.0", "2026-12-24"],
      ["1.0.0", "2026-11-01"],
    ]);
    const [added, fixed] = releases[1].groups;
    expect(added.title).toBe("Added");
    expect(fixed).toEqual({ title: "Fixed", items: [{ content: [text("Footer spacing")], children: [] }] });
    expect(added.items).toEqual([
      {
        content: [text("Version history page")],
        children: [
          {
            content: [text("Linked from the version dialog")],
            children: [{ content: [text("With an anchor per version")], children: [] }],
          },
          { content: [text("Lists GitHub releases")], children: [] },
        ],
      },
      { content: [text("Another change on two lines")], children: [] },
    ]);
  });

  it("finds the latest release and any unreleased changes", () => {
    const releases = parseChangelog(valid);
    expect(latestRelease(releases).version).toBe("1.1.0");
    expect(unreleasedChanges(releases)?.groups[0].items[0].content).toEqual([text("A new thing")]);
  });

  it("treats an empty or missing Unreleased section as no unreleased changes", () => {
    const empty = parseChangelog(changelog("## [Unreleased]\n\n## [1.0.0] - 2026-11-01\n\n### Added\n\n- First\n"));
    expect(empty[0]).toEqual({ version: "Unreleased", date: null, groups: [] });
    expect(unreleasedChanges(empty)).toBeNull();
    const missing = parseChangelog(changelog("## [1.0.0] - 2026-11-01\n\n### Added\n\n- First\n"));
    expect(missing.map((release) => release.version)).toEqual(["1.0.0"]);
    expect(unreleasedChanges(missing)).toBeNull();
    expect(latestRelease(missing).version).toBe("1.0.0");
  });

  it("accepts pre-release versions in precedence order and CRLF line endings", () => {
    const releases = parseChangelog(
      changelog("## [1.0.0] - 2026-11-02\n\n### Added\n\n- Final\n\n## [1.0.0-rc.1] - 2026-11-01\n\n### Added\n\n- Candidate\n").replace(/\n/g, "\r\n"),
    );
    expect(releases.map((release) => release.version)).toEqual(["1.0.0", "1.0.0-rc.1"]);
  });

  it.each([
    ["a heading that is not a version", "## Version 1.0.0\n\n### Added\n\n- x\n", /line 3: Expected "## \[Unreleased\]"/],
    ["a version that is not semver", "## [1.0] - 2026-11-01\n\n### Added\n\n- x\n", /"1\.0" is not a semantic version/],
    ["a version without a date", "## [1.0.0]\n\n### Added\n\n- x\n", /needs a release date/],
    ["an invalid date", "## [1.0.0] - 2026-02-30\n\n### Added\n\n- x\n", /"2026-02-30" is not a date/],
    ["a date in another format", "## [1.0.0] - 12/24/2026\n\n### Added\n\n- x\n", /is not a date/],
    ["a dated Unreleased section", "## [Unreleased] - 2026-11-01\n\n## [1.0.0] - 2026-11-01\n\n### Added\n\n- x\n", /takes no date/],
    ["Unreleased after a version", "## [1.0.0] - 2026-11-01\n\n### Added\n\n- x\n\n## [Unreleased]\n", /must be the first section/],
    ["versions in ascending order", "## [1.0.0] - 2026-11-01\n\n### Added\n\n- x\n\n## [1.1.0] - 2026-12-01\n\n### Added\n\n- y\n", /1\.1\.0 must come after 1\.0\.0/],
    ["a duplicate version", "## [1.0.0] - 2026-11-01\n\n### Added\n\n- x\n\n## [1.0.0] - 2026-11-01\n\n### Fixed\n\n- y\n", /1\.0\.0 appears more than once/],
    ["an unknown change type", "## [1.0.0] - 2026-11-01\n\n### New\n\n- x\n", /"### New" is not one of/],
    ["a repeated change type", "## [1.0.0] - 2026-11-01\n\n### Added\n\n- x\n\n### Added\n\n- y\n", /more than one "### Added"/],
    ["an empty group", "## [1.0.0] - 2026-11-01\n\n### Added\n\n### Fixed\n\n- y\n", /"### Added" has no entries/],
    ["a release with no changes", "## [1.0.0] - 2026-11-01\n", /1\.0\.0 lists no changes/],
    ["a bullet outside a group", "## [1.0.0] - 2026-11-01\n\n- x\n", /under a "### <type>" heading/],
    ["a paragraph inside a release", "## [1.0.0] - 2026-11-01\n\n### Added\n\n- x\n\nSome prose.\n", /Expected a "- " bullet/],
    ["a badly indented nested bullet", "## [1.0.0] - 2026-11-01\n\n### Added\n\n- x\n - y\n", /at least two spaces/],
    ["no released version", "## [Unreleased]\n\n### Added\n\n- x\n", /at least one released version/],
    ["text after the link definitions", "## [1.0.0] - 2026-11-01\n\n### Added\n\n- x\n\n[1.0.0]: https://example.com\n\n- stray\n", /Only link definitions/],
  ])("rejects %s", (_, sections, message) => {
    expect(() => parseChangelog(changelog(sections))).toThrow(message);
  });

  it("rejects a file without any version", () => {
    expect(() => parseChangelog("# Changelog\n\nNothing yet.\n")).toThrow(/at least one released version/);
  });
});

describe("parseInline", () => {
  it("parses code, strong, emphasis and links", () => {
    expect(parseInline("Run `npm test` for **all _the_ tests**, see [the docs](https://example.com/docs).")).toEqual([
      text("Run "),
      { type: "code", text: "npm test" },
      text(" for "),
      { type: "strong", children: [text("all "), { type: "emphasis", children: [text("the")] }, text(" tests")] },
      text(", see "),
      { type: "link", href: "https://example.com/docs", children: [text("the docs")] },
      text("."),
    ]);
  });

  it("keeps relative links and autolinks", () => {
    expect(parseInline("[history](/admin/versions#v0.1.0) <https://example.com>")).toEqual([
      { type: "link", href: "/admin/versions#v0.1.0", children: [text("history")] },
      text(" "),
      { type: "link", href: "https://example.com", children: [text("https://example.com")] },
    ]);
  });

  it.each(["javascript:alert(1)", "JAVASCRIPT:alert(1)", "data:text/html,x", "mailto:help@example.com", "//evil.example", "vbscript:x"])(
    "renders a link to %s as plain text",
    (href) => {
      expect(parseInline(`click [here](${href}) now`)).toEqual([text("click here now")]);
    },
  );

  it("leaves snake_case, lone markers, escapes and unclosed markup as text", () => {
    expect(parseInline("snake_case_name 2 * 3 \\*not em\\* **open `tick")).toEqual([
      text("snake_case_name 2 * 3 *not em* **open `tick"),
    ]);
  });

  it("does not parse markup inside code or nest links in links", () => {
    expect(parseInline("`**x**` [a [b](https://b.example)](https://a.example)")).toEqual([
      { type: "code", text: "**x**" },
      text(" "),
      { type: "link", href: "https://a.example", children: [text("a b")] },
    ]);
  });
});

describe("helpers", () => {
  it("checks link addresses", () => {
    expect(isSafeHref("https://example.com/a?b#c")).toBe(true);
    expect(isSafeHref("http://example.com")).toBe(true);
    expect(isSafeHref("/admin/versions")).toBe(true);
    expect(isSafeHref("#v0.1.0")).toBe(true);
    expect(isSafeHref("docs/setup.md")).toBe(true);
    expect(isSafeHref("https://")).toBe(false);
    expect(isSafeHref("https://exa mple.com")).toBe(false);
    expect(isSafeHref("java\tscript:x")).toBe(false);
  });

  it("orders semantic versions", () => {
    expect(compareSemver("1.10.0", "1.9.9")).toBeGreaterThan(0);
    expect(compareSemver("1.0.0", "1.0.0-rc.1")).toBeGreaterThan(0);
    expect(compareSemver("1.0.0-alpha", "1.0.0-alpha.1")).toBeLessThan(0);
    expect(compareSemver("1.0.0-alpha.beta", "1.0.0-beta")).toBeLessThan(0);
    expect(compareSemver("1.0.0-2", "1.0.0-10")).toBeLessThan(0);
    expect(compareSemver("1.0.0+build.1", "1.0.0")).toBe(0);
  });

  it("extracts one version's notes as written", () => {
    expect(releaseNotesMarkdown(valid, "1.0.0")).toBe("### Security\n\n- Safer links");
    expect(releaseNotesMarkdown(valid, "1.1.0")).toMatch(/^### Added\n\n- Version history page\n  - Linked/);
    expect(() => releaseNotesMarkdown(valid, "9.9.9")).toThrow(/9\.9\.9 is not in the changelog/);
  });
});

describe("CHANGELOG.md", () => {
  const source = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8");

  it("is valid", () => {
    expect(() => parseChangelog(source)).not.toThrow();
  });

  it("has the version in package.json as its latest release", () => {
    // Release by moving the Unreleased changes to a new version and updating package.json to match.
    expect(packageJson.version).toBe(latestRelease(parseChangelog(source)).version);
  });

  // Versions from before the changelog have no tags, so only Unreleased and the newest release
  // must be linked; any other link must still point at this repository.
  it("links Unreleased and the newest release, and every link points at this repository", () => {
    const releases = parseChangelog(source);
    for (const version of ["Unreleased", latestRelease(releases).version]) {
      expect(source).toMatch(new RegExp(`^\\[${version.replace(/\./g, "\\.")}\\]: https://github\\.com/jcella-newhaven-edu/unewhaven-kb/`, "m"));
    }
    for (const [, , url] of source.matchAll(/^\[([^\]]+)\]: (\S+)$/gm)) {
      expect(url).toMatch(/^https:\/\/github\.com\/jcella-newhaven-edu\/unewhaven-kb\//);
    }
  });
});
