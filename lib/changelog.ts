// Parses CHANGELOG.md (Keep a Changelog 1.1 style) into plain data.
// next.config.ts, .github/scripts/release-notes.mjs (run by Node directly) and the admin pages all use
// this file, so it imports nothing and uses no TypeScript-only runtime syntax such as enums.

export type Inline =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "strong"; children: Inline[] }
  | { type: "emphasis"; children: Inline[] }
  | { type: "link"; href: string; children: Inline[] };

export type ChangelogItem = { content: Inline[]; children: ChangelogItem[] };

export type ChangelogGroup = { title: string; items: ChangelogItem[] };

export type ChangelogRelease = {
  // "Unreleased" or a semantic version such as "0.1.0".
  version: string;
  // YYYY-MM-DD, or null for Unreleased.
  date: string | null;
  groups: ChangelogGroup[];
};

export const UNRELEASED = "Unreleased";

const CHANGE_TYPES = ["Added", "Changed", "Deprecated", "Removed", "Fixed", "Security"] as const;

// https://semver.org/#is-there-a-suggested-regular-expression-regex-to-check-a-semver-string
const semverPattern =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;
const releaseHeadingPattern = /^## \[([^\]]+)\](?: - (\S+))?\s*$/;
const groupHeadingPattern = /^### (.+?)\s*$/;
const bulletPattern = /^( *)[-*] (.*)$/;
const linkDefinitionPattern = /^\[[^\]]+\]: \S+$/;

class ChangelogError extends Error {
  constructor(message: string, line?: number) {
    super(line ? `CHANGELOG.md line ${line}: ${message}` : `CHANGELOG.md: ${message}`);
    this.name = "ChangelogError";
  }
}

function isSemver(value: string): boolean {
  return semverPattern.test(value);
}

// parseCalendarDate in lib/date-format.ts checks the same way; this file imports nothing.
function isIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

// Semantic version precedence: negative when a < b. Build metadata is ignored.
export function compareSemver(a: string, b: string): number {
  const [coreA, preA] = splitVersion(a);
  const [coreB, preB] = splitVersion(b);
  for (let i = 0; i < 3; i++) {
    if (coreA[i] !== coreB[i]) return coreA[i] - coreB[i];
  }
  if (!preA.length || !preB.length) return preB.length - preA.length;
  for (let i = 0; i < Math.max(preA.length, preB.length); i++) {
    if (i >= preA.length) return -1;
    if (i >= preB.length) return 1;
    const [x, y] = [preA[i], preB[i]];
    if (x === y) continue;
    const [numX, numY] = [/^\d+$/.test(x), /^\d+$/.test(y)];
    if (numX && numY) return Number(x) - Number(y);
    if (numX !== numY) return numX ? -1 : 1;
    return x < y ? -1 : 1;
  }
  return 0;
}

function splitVersion(version: string): [number[], string[]] {
  const [withoutBuild] = version.split("+");
  const dash = withoutBuild.indexOf("-");
  const core = dash === -1 ? withoutBuild : withoutBuild.slice(0, dash);
  const pre = dash === -1 ? [] : withoutBuild.slice(dash + 1).split(".");
  return [core.split(".").map(Number), pre];
}

// Links may go to http(s) addresses or be relative (/path, #anchor, ./file, docs/file). Anything
// with another scheme, such as javascript: or mailto:, or a protocol-relative //host, is not a link.
// The admin pages open /paths in the app and resolve the other relative links against CHANGELOG.md
// in the repository (changelogHref in lib/build-label.ts).
export function isSafeHref(href: string): boolean {
  if (!href || /[\s\\<>"'`]/.test(href) || [...href].some((char) => char.charCodeAt(0) < 0x20 || char.charCodeAt(0) === 0x7f)) {
    return false;
  }
  if (/^https?:\/\/[^/?#]+/i.test(href)) return true;
  if (href.startsWith("//")) return false;
  const schemeEnd = href.search(/[/?#]/);
  return !(schemeEnd === -1 ? href : href.slice(0, schemeEnd)).includes(":");
}

// Inline markdown: `code`, **strong** / __strong__, *emphasis* / _emphasis_, [text](href),
// <https://autolink> and backslash escapes. Everything else is text.
export function parseInline(source: string, allowLinks = true): Inline[] {
  const out: Inline[] = [];
  let text = "";
  const flush = () => {
    if (text) out.push({ type: "text", text });
    text = "";
  };
  const push = (...nodes: Inline[]) => {
    for (const node of nodes) {
      if (node.type === "text") text += node.text;
      else {
        flush();
        out.push(node);
      }
    }
  };

  let i = 0;
  while (i < source.length) {
    const char = source[i];

    if (char === "\\" && i + 1 < source.length && /[!-/:-@[-`{-~]/.test(source[i + 1])) {
      text += source[i + 1];
      i += 2;
      continue;
    }

    if (char === "`") {
      const run = /^`+/.exec(source.slice(i))![0];
      const end = findBacktickRun(source, i + run.length, run.length);
      if (end !== -1) {
        let code = source.slice(i + run.length, end);
        if (code.length > 1 && code.startsWith(" ") && code.endsWith(" ") && code.trim()) code = code.slice(1, -1);
        push({ type: "code", text: code });
        i = end + run.length;
      } else {
        text += run;
        i += run.length;
      }
      continue;
    }

    if (char === "*" || char === "_") {
      const marker = source[i + 1] === char ? char + char : char;
      const end = findClosingMarker(source, i, marker);
      if (end !== -1) {
        const children = parseInline(source.slice(i + marker.length, end), allowLinks);
        push({ type: marker.length === 2 ? "strong" : "emphasis", children });
        i = end + marker.length;
        continue;
      }
      text += marker;
      i += marker.length;
      continue;
    }

    if (char === "[") {
      const link = matchLink(source, i);
      if (link) {
        const children = parseInline(link.label, false);
        if (allowLinks && isSafeHref(link.href)) push({ type: "link", href: link.href, children });
        else push(...children);
        i = link.end;
        continue;
      }
    }

    if (char === "<") {
      const autolink = /^<(https?:\/\/[^\s<>]+)>/i.exec(source.slice(i));
      if (autolink) {
        const href = autolink[1];
        if (allowLinks && isSafeHref(href)) push({ type: "link", href, children: [{ type: "text", text: href }] });
        else text += href;
        i += autolink[0].length;
        continue;
      }
    }

    text += char;
    i++;
  }
  flush();
  return out;
}

function findBacktickRun(source: string, from: number, length: number): number {
  for (let i = from; i < source.length; i++) {
    if (source[i] !== "`") continue;
    let end = i;
    while (source[end] === "`") end++;
    if (end - i === length) return i;
    i = end;
  }
  return -1;
}

const isWordChar = (char: string | undefined) => !!char && /[\p{L}\p{N}]/u.test(char);
const isSpace = (char: string | undefined) => char === undefined || /\s/.test(char);

// The opening marker must be followed by non-space; the closing one preceded by non-space.
// Underscores must sit at word boundaries, so snake_case stays text.
function findClosingMarker(source: string, start: number, marker: string): number {
  const after = start + marker.length;
  if (isSpace(source[after])) return -1;
  if (marker[0] === "_" && isWordChar(source[start - 1])) return -1;
  for (let i = after + 1; i <= source.length - marker.length; i++) {
    if (source[i] === "\\") {
      i++;
      continue;
    }
    if (source[i] === "`") {
      const run = /^`+/.exec(source.slice(i))![0];
      const end = findBacktickRun(source, i + run.length, run.length);
      if (end !== -1) i = end + run.length - 1;
      continue;
    }
    if (!source.startsWith(marker, i) || isSpace(source[i - 1])) continue;
    // A single marker must not be half of a double one.
    if (marker.length === 1 && (source[i + 1] === marker || source[i - 1] === marker)) continue;
    if (marker[0] === "_" && isWordChar(source[i + marker.length])) continue;
    return i;
  }
  return -1;
}

function matchLink(source: string, start: number): { label: string; href: string; end: number } | null {
  let depth = 0;
  for (let i = start; i < source.length; i++) {
    if (source[i] === "\\") {
      i++;
    } else if (source[i] === "[") {
      depth++;
    } else if (source[i] === "]" && --depth === 0) {
      if (source[i + 1] !== "(") return null;
      // The address may contain balanced parentheses.
      let parens = 0;
      for (let close = i + 1; close < source.length; close++) {
        if (source[close] === "(") parens++;
        else if (source[close] === ")" && --parens === 0) {
          return { label: source.slice(start + 1, i), href: source.slice(i + 2, close).trim(), end: close + 1 };
        }
      }
      return null;
    }
  }
  return null;
}

type OpenItem = { indent: number; raw: string; item: ChangelogItem; line: number };

// Throws a ChangelogError naming the line for anything this parser does not expect, so a
// mistake in CHANGELOG.md fails the build instead of showing wrong notes.
export function parseChangelog(source: string): ChangelogRelease[] {
  const releases: ChangelogRelease[] = [];
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  let release: ChangelogRelease | null = null;
  let group: ChangelogGroup | null = null;
  let groupLine = 0;
  let open: OpenItem[] = [];
  let pending: OpenItem[] = [];
  let inLinkDefinitions = false;
  let seenTitle = false;

  const finishItems = () => {
    for (const entry of pending) entry.item.content = parseInline(entry.raw.trim());
    pending = [];
    open = [];
  };
  const finishGroup = () => {
    finishItems();
    if (group && !group.items.length) throw new ChangelogError(`"### ${group.title}" has no entries.`, groupLine);
    group = null;
  };

  lines.forEach((line, index) => {
    const number = index + 1;
    if (!line.trim()) return;

    if (linkDefinitionPattern.test(line)) {
      finishGroup();
      inLinkDefinitions = true;
      return;
    }
    if (inLinkDefinitions) {
      throw new ChangelogError("Only link definitions such as \"[0.1.0]: https://...\" may follow the link definitions at the end.", number);
    }

    if (line.startsWith("# ")) {
      if (seenTitle || releases.length) throw new ChangelogError("Only the first heading may be a \"# \" title.", number);
      seenTitle = true;
      return;
    }

    if (line.startsWith("## ")) {
      finishGroup();
      const match = releaseHeadingPattern.exec(line);
      if (!match) {
        throw new ChangelogError(`Expected "## [Unreleased]" or "## [x.y.z] - YYYY-MM-DD", found "${line}".`, number);
      }
      const [, version, date] = match;
      if (version === UNRELEASED) {
        if (date) throw new ChangelogError("\"## [Unreleased]\" takes no date.", number);
        if (releases.length) throw new ChangelogError("\"## [Unreleased]\" must be the first section.", number);
      } else {
        if (!isSemver(version)) throw new ChangelogError(`"${version}" is not a semantic version such as 1.2.3.`, number);
        if (!date) throw new ChangelogError(`Version ${version} needs a release date: "## [${version}] - YYYY-MM-DD".`, number);
        if (!isIsoDate(date)) throw new ChangelogError(`"${date}" is not a date in YYYY-MM-DD form.`, number);
        const previous = releases.findLast((entry) => entry.version !== UNRELEASED);
        if (releases.some((entry) => entry.version === version)) {
          throw new ChangelogError(`Version ${version} appears more than once.`, number);
        }
        if (previous && compareSemver(version, previous.version) >= 0) {
          throw new ChangelogError(`Version ${version} must come after ${previous.version}: list the newest version first.`, number);
        }
      }
      release = { version, date: date ?? null, groups: [] };
      releases.push(release);
      return;
    }

    if (!release) {
      if (/^#{3,} |^[-*] /.test(line)) throw new ChangelogError("Expected a \"## [version]\" heading before this line.", number);
      // The introduction before the first version.
      return;
    }

    if (line.startsWith("#")) {
      const match = groupHeadingPattern.exec(line);
      if (!match) throw new ChangelogError(`Expected "### <type>" such as "### Added", found "${line}".`, number);
      const title = match[1];
      if (!(CHANGE_TYPES as readonly string[]).includes(title)) {
        throw new ChangelogError(`"### ${title}" is not one of: ${CHANGE_TYPES.join(", ")}.`, number);
      }
      finishGroup();
      if (release.groups.some((entry) => entry.title === title)) {
        throw new ChangelogError(`Version ${release.version} has more than one "### ${title}" group.`, number);
      }
      group = { title, items: [] };
      groupLine = number;
      release.groups.push(group);
      return;
    }

    const bullet = bulletPattern.exec(line);
    if (bullet) {
      if (!group) throw new ChangelogError("Put each change under a \"### <type>\" heading such as \"### Added\".", number);
      const indent = bullet[1].length;
      while (open.length && open.at(-1)!.indent >= indent) open.pop();
      if (!open.length && indent > 0) throw new ChangelogError("The first bullet of a group cannot be indented.", number);
      const parent = open.at(-1);
      if (parent && indent < parent.indent + 2) {
        throw new ChangelogError("Indent a nested bullet at least two spaces more than its parent.", number);
      }
      const entry: OpenItem = { indent, raw: bullet[2], item: { content: [], children: [] }, line: number };
      (parent ? parent.item.children : group.items).push(entry.item);
      open.push(entry);
      pending.push(entry);
      return;
    }

    // An indented line continues the bullet above it.
    const last = open.at(-1);
    if (last && /^ +\S/.test(line)) {
      last.raw += ` ${line.trim()}`;
      return;
    }
    throw new ChangelogError(`Expected a "- " bullet or a heading, found "${line.trim()}".`, number);
  });
  finishGroup();

  const released = releases.filter((entry) => entry.version !== UNRELEASED);
  if (!released.length) throw new ChangelogError("Add at least one released version: \"## [x.y.z] - YYYY-MM-DD\".");
  for (const entry of released) {
    if (!entry.groups.length) throw new ChangelogError(`Version ${entry.version} lists no changes.`);
  }
  return releases;
}

export function latestRelease(releases: ChangelogRelease[]): ChangelogRelease {
  const release = releases.find((entry) => entry.version !== UNRELEASED);
  if (!release) throw new ChangelogError("Add at least one released version: \"## [x.y.z] - YYYY-MM-DD\".");
  return release;
}

// Unreleased changes, or null when there are none.
export function unreleasedChanges(releases: ChangelogRelease[]): ChangelogRelease | null {
  const unreleased = releases.find((entry) => entry.version === UNRELEASED);
  return unreleased?.groups.length ? unreleased : null;
}

// The markdown under one version's heading, as written, for a GitHub release.
export function releaseNotesMarkdown(source: string, version: string): string {
  parseChangelog(source);
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const start = lines.findIndex((line) => releaseHeadingPattern.exec(line)?.[1] === version);
  if (start === -1) throw new ChangelogError(`Version ${version} is not in the changelog.`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith("## ") || linkDefinitionPattern.test(line));
  return (end === -1 ? rest : rest.slice(0, end)).join("\n").trim();
}
