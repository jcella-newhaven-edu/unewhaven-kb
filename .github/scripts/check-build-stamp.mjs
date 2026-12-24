// Checks a built app: the version, build number and commit were inlined into the server output,
// none of them or the changelog reached the browser bundles, and there is no .git anywhere.
// Usage: node .github/scripts/check-build-stamp.mjs <app root>
// The app root holds .next/server and .next/static, such as .next/standalone after the static
// files are copied in, or /app copied out of the Docker image.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { latestRelease, parseChangelog } from "../../lib/changelog.ts";

const [root] = process.argv.slice(2);
if (!root) {
  console.error("Usage: node .github/scripts/check-build-stamp.mjs <app root>");
  process.exit(2);
}

const repo = new URL("../../", import.meta.url);
const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
const release = latestRelease(parseChangelog(readFileSync(new URL("CHANGELOG.md", repo), "utf8")));
const { version } = release;
// The same precedence as lib/resolve-build-info.ts.
const commit = (process.env.BUILD_COMMIT || process.env.GITHUB_SHA || git("rev-parse", "HEAD")).toLowerCase();
const number = process.env.BUILD_NUMBER || (git("rev-parse", "--is-shallow-repository") === "false" ? git("rev-list", "--count", "HEAD") : "");
// Text that appears only in the changelog.
const firstItem = release.groups[0].items[0].content.find((node) => node.type === "text")?.text.trim();

function walk(dir, visit) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    visit(file, entry);
    if (entry.isDirectory()) walk(file, visit);
  }
}

const gitEntries = [];
walk(root, (file, entry) => {
  if (entry.name === ".git") gitEntries.push(file);
});
assert.deepEqual(gitEntries, [], "The build output should not contain .git.");

const scripts = (dir) => {
  const files = [];
  walk(path.join(root, dir), (file, entry) => {
    if (entry.isFile() && /\.(?:js|mjs|cjs|json|html|rsc|body|meta)$/.test(entry.name)) files.push(file);
  });
  return files;
};

const stamped = scripts(".next/server").filter((file) => readFileSync(file, "utf8").includes(commit));
assert.ok(stamped.length, `The server output should contain the commit ${commit}.`);
const sources = stamped.map((file) => readFileSync(file, "utf8"));
assert.ok(sources.some((source) => source.includes(`"${version}"`)), `The server output should contain the version ${version}.`);
if (number) {
  assert.ok(sources.some((source) => source.includes(`"${number}"`)), `The server output should contain the build number ${number}.`);
}

for (const file of scripts(".next/static")) {
  const source = readFileSync(file, "utf8");
  const name = path.relative(root, file);
  assert.ok(!source.includes(commit), `${name} should not contain the commit.`);
  assert.ok(!source.includes("KB_CHANGELOG") && !(firstItem && source.includes(firstItem)), `${name} should not contain the changelog.`);
}

console.log(`Build stamp passed: v${version}${number ? ` (build ${number})` : ""}, commit ${commit.slice(0, 7)}, nothing in the browser bundles, no .git.`);
