// Prints "version=<x.y.z>" for $GITHUB_OUTPUT and writes that version's notes from CHANGELOG.md
// to the file given as the first argument. Fails if CHANGELOG.md is malformed or package.json's
// version is not the newest release in it. Node runs lib/changelog.ts directly; it has no imports.
import { readFileSync, writeFileSync } from "node:fs";
import { latestRelease, parseChangelog, releaseNotesMarkdown, unreleasedChanges } from "../../lib/changelog.ts";

const [notesFile] = process.argv.slice(2);
if (!notesFile) {
  console.error("Usage: node .github/scripts/release-notes.mjs <notes-file>");
  process.exit(2);
}

const root = new URL("../../", import.meta.url);
const source = readFileSync(new URL("CHANGELOG.md", root), "utf8");
const { version: packageVersion } = JSON.parse(readFileSync(new URL("package.json", root), "utf8"));

let version;
let releases;
try {
  releases = parseChangelog(source);
  ({ version } = latestRelease(releases));
} catch (error) {
  console.error(`::error file=CHANGELOG.md::${error.message}`);
  process.exit(1);
}
if (packageVersion !== version) {
  console.error(`::error file=package.json::package.json has version ${packageVersion}, but the newest release in CHANGELOG.md is ${version}. Make them match.`);
  process.exit(1);
}

if (unreleasedChanges(releases)?.groups.length) {
  console.error(`::warning file=CHANGELOG.md::CHANGELOG.md still lists unreleased changes. They are in this commit but not in the notes for ${version}; move them into a new version before the next merge to main.`);
}

writeFileSync(notesFile, `${releaseNotesMarkdown(source, version)}\n`);
console.log(`version=${version}`);
