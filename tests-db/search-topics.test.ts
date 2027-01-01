// The results page's Topic filter against PostgreSQL, with the Next.js cache and request calls
// stubbed: a topic takes in its subtopics and every guide listed under it, it narrows both of the
// audience tiers and the lookups of what they left out, the counts the page shows, and Search
// insights, which a topic never decides.
import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { submitSearch } from "@/app/search/actions";
import type { ArticleAudience } from "@/lib/article-audience";
import { getTopicMemberships, searchArticles, searchGuides, type SearchResult } from "@/lib/data/search";
import { searchWithFilters } from "@/lib/data/search-page";
import { resetSearchMissCaps } from "@/lib/data/search-insights";
import { queryRows } from "@/lib/postgres";
import { createArticle, createTopic, uniqueSlug } from "./fixtures";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn(), updateTag: vi.fn(), revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "198.51.100.78" }) }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((location: string) => {
    throw new Error(`redirect ${location}`);
  }),
  unstable_rethrow: vi.fn(),
}));

/** A made-up word no other test's article uses, in letters only so the English stemmer leaves it alone. */
function word() {
  return `zq${[...randomBytes(8)].map((byte) => String.fromCharCode(97 + (byte % 26))).join("")}`;
}

async function subtopic(parent: string) {
  const slug = uniqueSlug("subtopic");
  await queryRows("INSERT INTO topics (slug, title, parent_slug) VALUES ($1, $2, $3)", [slug, `Subtopic ${slug}`, parent]);
  return slug;
}

/** A published guide in this topic (and any others listed), with this title and audience. */
async function guide(topicSlug: string, title: string, audience: ArticleAudience = "everyone", alsoIn: string[] = []) {
  const { slug } = await createArticle({ topicSlug, title, bodyText: title });
  await queryRows("UPDATE articles SET audience = $2 WHERE slug = $1", [slug, audience]);
  for (const other of alsoIn) await queryRows("INSERT INTO article_topics (article_slug, topic_slug) VALUES ($1, $2)", [slug, other]);
  return slug;
}

const slugs = (results: SearchResult[]) => results.map(({ slug }) => slug);

let network: string;
let vpn: string;
let accounts: string;

beforeEach(async () => {
  network = await createTopic();
  vpn = await subtopic(network);
  accounts = await createTopic();
});

describe("the Topic filter in searchArticles", () => {
  it("finds the guides under the topic, its subtopics and those listed under it as another topic", async () => {
    const term = word();
    const own = await guide(network, `${term} campus wifi`);
    const inSub = await guide(vpn, `${term} vpn client`);
    const listedToo = await guide(accounts, `${term} vpn password`, "everyone", [vpn]);
    const elsewhere = await guide(accounts, `${term} password reset`);

    const all = await searchArticles(term, 50);
    expect(slugs(all).sort()).toEqual([own, inSub, listedToo, elsewhere].sort());
    const narrowed = await searchArticles(term, 50, "all", [network, vpn]);
    expect(slugs(narrowed).sort()).toEqual([own, inSub, listedToo].sort());
    // Prefixes and the limit work within the topic too.
    expect(slugs(await searchArticles(term.slice(0, 7), 50, "all", [accounts])).sort()).toEqual([listedToo, elsewhere].sort());
    expect(await searchArticles(term, 1, "all", [accounts])).toHaveLength(1);
    // With the Audience filter as well.
    const forStaff = await guide(network, `${term} lab printers`, "faculty_staff");
    expect(slugs(await searchArticles(term, 50, "students", [network, vpn]))).not.toContain(forStaff);
    expect(slugs(await searchArticles(term, 50, "faculty-staff", [network, vpn]))).toContain(forStaff);
    // A topic with no guides, or one that doesn't exist, finds nothing.
    expect(await searchArticles(term, 50, "all", ["no-such-topic"])).toEqual([]);
  });

  it("returns each result's primary topic and its icon", async () => {
    const term = word();
    await queryRows("UPDATE topics SET icon = 'wifi', title = 'Wi-Fi placeholder' WHERE slug = $1", [network]);
    await guide(network, `${term} wifi`);
    const [result] = await searchArticles(term, 5, "all", [network]);
    expect(result).toMatchObject({ topicSlug: network, topicTitle: "Wi-Fi placeholder", topicIcon: "wifi" });
  });
});

describe("the Topic filter with the audience the words pick", () => {
  it("keeps both tiers inside the topic: tagged guides first, then guides for everyone", async () => {
    const term = word();
    const taggedIn = await guide(vpn, `${term} lab access`, "students");
    const everyoneIn = await guide(network, `${term} printing`, "everyone");
    const taggedOut = await guide(accounts, `${term} loans`, "students");
    const everyoneOut = await guide(accounts, `${term} reset`, "everyone");
    const staffIn = await guide(network, `${term} grading`, "faculty_staff");

    const { results, inferredAudience } = await searchGuides(`students ${term}`, 50, null, [network, vpn]);
    expect(inferredAudience).toBe("students");
    expect(slugs(results)).toEqual([taggedIn, everyoneIn]);
    for (const left of [taggedOut, everyoneOut, staffIn]) expect(slugs(results)).not.toContain(left);
  });

  it("lists every guide tagged for the audience in the topic for a bare audience word", async () => {
    const taggedIn = await guide(network, `${word()} lockers`, "students");
    const taggedOut = await guide(accounts, `${word()} lockers`, "students");
    const { results } = await searchGuides("student", 500, null, [network, vpn]);
    expect(slugs(results)).toContain(taggedIn);
    expect(slugs(results)).not.toContain(taggedOut);
    expect(results.every((result) => result.audience === "students" || result.audience === "everyone")).toBe(true);
  });

  it("says what was left out within the topic only", async () => {
    const term = word();
    // Only the other audience's guide matches, and it's in another topic: nothing was left out here.
    await guide(accounts, `${term} grading`, "faculty_staff");
    const outside = await searchGuides(`students ${term}`, 50, null, [network, vpn]);
    expect(outside).toMatchObject({ results: [], otherLeftOut: false, taggedLeftOut: false });
    // The same in its own topic.
    const inside = await searchGuides(`students ${term}`, 50, null, [accounts]);
    expect(inside).toMatchObject({ results: [], otherLeftOut: true });
  });
});

describe("getTopicMemberships", () => {
  it("lists each guide's primary topic and its other topics", async () => {
    const term = word();
    const a = await guide(network, `${term} a`, "everyone", [accounts]);
    const b = await guide(vpn, `${term} b`);
    const rows = await getTopicMemberships([a, b]);
    expect(rows.map(({ articleSlug, topicSlug }) => `${articleSlug}:${topicSlug}`).sort()).toEqual(
      [`${a}:${network}`, `${a}:${accounts}`, `${b}:${vpn}`].sort(),
    );
    expect(await getTopicMemberships([])).toEqual([]);
  });
});

describe("searchWithFilters", () => {
  it("counts topics and audiences from the search, each narrowed by the other filter", async () => {
    const term = word();
    await guide(network, `${term} wifi`, "everyone");
    await guide(vpn, `${term} vpn`, "students");
    await guide(accounts, `${term} grades`, "faculty_staff", [network]);
    await guide(accounts, `${term} reset`, "everyone");

    const every = await searchWithFilters(term, null, null);
    expect(every.shown).toHaveLength(4);
    expect(every.allTopicsCount).toBe(4);
    expect(every.topic).toBeNull();
    const counts = Object.fromEntries(every.topicFacets.map(({ slug, count }) => [slug, count]));
    expect(counts).toEqual({ [network]: 3, [accounts]: 2 });
    expect(every.audienceFacets.map(({ value, count }) => [value, count])).toEqual([["all", 4], ["students", 3], ["faculty-staff", 3]]);
    expect(every.countsCapped).toBe(false);

    // A subtopic's slug narrows to its topic; the topic counts stay those of every topic.
    const inNetwork = await searchWithFilters(term, "students", vpn);
    expect(inNetwork.topic?.slug).toBe(network);
    expect(inNetwork.shown).toHaveLength(2);
    expect(inNetwork.allTopicsCount).toBe(3);
    expect(Object.fromEntries(inNetwork.topicFacets.map(({ slug, count }) => [slug, count]))).toEqual({ [network]: 2, [accounts]: 1 });
    // The Audience counts are in the topic: All 3, Students (chosen) 2, Faculty and staff 2.
    expect(inNetwork.audienceFacets.map(({ count }) => count)).toEqual([3, 2, 2]);

    // An unknown topic is every topic.
    expect((await searchWithFilters(term, null, "no-such-topic")).shown).toHaveLength(4);
  });

  it("gives the chosen topic the count it lists, even when the search in every topic is capped before its guides", async () => {
    const term = word();
    // 52 guides in Accounts come first (same rank, title order), so the first 50 counted hold none of Network's.
    for (let i = 0; i < 52; i++) await guide(accounts, `${term} alpha ${String(i).padStart(2, "0")}`);
    for (let i = 0; i < 5; i++) await guide(network, `${term} zulu ${String(i).padStart(2, "0")}`);

    const inNetwork = await searchWithFilters(term, null, network);
    expect(inNetwork.shown).toHaveLength(5);
    expect(inNetwork.countsCapped).toBe(true);
    expect(inNetwork.allTopicsCount).toBe(50);
    const counts = Object.fromEntries(inNetwork.topicFacets.map(({ slug, count }) => [slug, count]));
    expect(counts).toEqual({ [network]: 5, [accounts]: 50 });
  });

  it("shows the audience the words picked as chosen", async () => {
    const term = word();
    await guide(network, `${term} labs`, "students");
    await guide(network, `${term} printing`, "everyone");
    await guide(network, `${term} grading`, "faculty_staff");
    const found = await searchWithFilters(`student ${term}`, null, network);
    expect(found.inferredAudience).toBe("students");
    expect(found.audience).toBe("students");
    expect(found.audienceFacets.map(({ value, count }) => [value, count])).toEqual([["all", 3], ["students", 2], ["faculty-staff", 2]]);
  });
});

describe("Search insights with the Topic filter", () => {
  const today = "(statement_timestamp() AT TIME ZONE 'UTC')::date";

  beforeEach(async () => {
    await queryRows("TRUNCATE search_no_result_daily");
    resetSearchMissCaps();
  });

  it("records no miss for a search that only a topic would empty", async () => {
    const term = word();
    await guide(accounts, `${term} reset`);
    expect(await searchArticles(term, 50, "all", [network, vpn])).toEqual([]);
    const form = new FormData();
    form.set("q", term);
    form.set("topic", network);
    await expect(submitSearch(form)).rejects.toThrow(`redirect /search?q=${term}`);
    const rows = await queryRows(`SELECT 1 FROM search_no_result_daily WHERE query_date = ${today} AND query = $1`, [term]);
    expect(rows).toHaveLength(0);
  });
});
