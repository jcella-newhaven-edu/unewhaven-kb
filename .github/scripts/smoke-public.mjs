import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

const [base, scenario] = process.argv.slice(2);
const title = "Reset your development password";
const { version } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
const slug = "cloud-dev-reset-password";

function request(path, init = {}) {
  return fetch(new URL(path, base), { signal: AbortSignal.timeout(3000), ...init });
}

async function successfulResponse(path) {
  const response = await request(path);
  assert.equal(response.status, 200, path);
  return response;
}

async function expectStatus(path, status) {
  const response = await request(path, { redirect: "manual" });
  await response.body?.cancel();
  assert.equal(response.status, status, path);
  return response;
}

let ready = false;
for (let attempt = 0; attempt < 40; attempt++) {
  const response = await request("/api/health").catch(() => null);
  if (response) {
    await response.body?.cancel();
    if (response.ok) {
      ready = true;
      break;
    }
  }
  await delay(250);
}
assert.ok(ready, "The server did not report healthy at /api/health.");

const health = await successfulResponse("/api/health");
assert.match(health.headers.get("cache-control") ?? "", /no-store/, "The health check should not be cached.");
assert.deepEqual(await health.json(), { status: "ok" });

const homeResponse = await successfulResponse("/");
assert.equal(homeResponse.headers.get("x-frame-options"), "DENY", "Pages should refuse framing.");
const home = await homeResponse.text();
assert.ok(home.includes(title), "The homepage should show the seeded article.");
const buildLabel = home.match(/v(\d+\.\d+\.\d+\S*) · build \d{8}\.\d{4}(?: \(([0-9a-f]{7})\))?/);
assert.ok(buildLabel, "The footer should show the version and build number.");
assert.equal(buildLabel[1], version, "The footer should show the version from package.json.");
if (process.env.GITHUB_SHA) {
  assert.equal(buildLabel[2], process.env.GITHUB_SHA.slice(0, 7), "The footer should show the commit that CI built.");
}
const stylesheet = home.match(/href="(\/_next\/static\/[^"]+\.css)"/)?.[1];
assert.ok(stylesheet, "The homepage should reference a compiled stylesheet.");
const css = await successfulResponse(stylesheet);
assert.match(css.headers.get("content-type") ?? "", /^text\/css\b/);
await css.body?.cancel();

const topic = await (await successfulResponse("/topics/cloud-dev-it")).text();
assert.ok(topic.includes(title), "The topic page should list the seeded article.");
const article = await (await successfulResponse(`/articles/${slug}`)).text();
assert.ok(article.includes("Use the development account portal to reset your password."), "The article body should render.");

// .github/scripts/smoke-fixture.sql adds this old URL.
const moved = await expectStatus("/articles/ci-old-reset-password?ref=smoke", 308);
const location = new URL(moved.headers.get("location") ?? "", base);
assert.equal(`${location.pathname}${location.search}`, `/articles/${slug}?ref=smoke`, "An old article URL should redirect to the current one.");
await expectStatus("/articles/ci-missing-article", 404);
await expectStatus("/topics/ci-missing-topic", 404);

const { results } = await (await successfulResponse("/api/search?q=reset+pass")).json();
const result = results.find((match) => match.slug === slug);
assert.equal(result?.title, title, "Search should find the seeded article.");

if (scenario === "upgrade") {
  assert.equal(result.summary, "An editorial summary from an existing deployment.");
  const legacyTopic = await (await successfulResponse("/topics/ci-legacy-topic")).text();
  assert.ok(legacyTopic.includes(title), "The secondary topic assignment should survive the upgrade.");
}

console.log(`Production smoke passed for ${scenario}: health, homepage, build label, CSS, topic, article, redirects, 404s, and search.`);
