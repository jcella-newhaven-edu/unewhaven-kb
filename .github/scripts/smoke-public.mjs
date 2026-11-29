import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

const [base, scenario] = process.argv.slice(2);
const title = "Reset your development password";
const slug = "cloud-dev-reset-password";

function request(path) {
  return fetch(new URL(path, base), { signal: AbortSignal.timeout(3000) });
}

async function successfulResponse(path) {
  const response = await request(path);
  assert.equal(response.status, 200, path);
  return response;
}

let ready = false;
for (let attempt = 0; attempt < 40; attempt++) {
  const response = await request("/").catch(() => null);
  if (response) {
    await response.body?.cancel();
    if (response.ok) {
      ready = true;
      break;
    }
  }
  await delay(250);
}
assert.ok(ready, "The standalone server did not serve the homepage.");

const home = await (await successfulResponse("/")).text();
assert.ok(home.includes(title), "The homepage should show the seeded article.");
const stylesheet = home.match(/href="(\/_next\/static\/[^"]+\.css)"/)?.[1];
assert.ok(stylesheet, "The homepage should reference a compiled stylesheet.");
const css = await successfulResponse(stylesheet);
assert.match(css.headers.get("content-type") ?? "", /^text\/css\b/);
await css.body?.cancel();

const topic = await (await successfulResponse("/topics/cloud-dev-it")).text();
assert.ok(topic.includes(title), "The topic page should list the seeded article.");
const article = await (await successfulResponse(`/articles/${slug}`)).text();
assert.ok(article.includes("Use the development account portal to reset your password."), "The article body should render.");

const { results } = await (await successfulResponse("/api/search?q=reset+pass")).json();
const result = results.find((match) => match.slug === slug);
assert.equal(result?.title, title, "Search should find the seeded article.");

if (scenario === "upgrade") {
  assert.equal(result.summary, "An editorial summary from an existing deployment.");
  const legacyTopic = await (await successfulResponse("/topics/ci-legacy-topic")).text();
  assert.ok(legacyTopic.includes(title), "The secondary topic assignment should survive the upgrade.");
}

console.log(`Production smoke passed for ${scenario}: homepage, CSS, topic, article, and search.`);
