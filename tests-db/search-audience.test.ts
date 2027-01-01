// Search that picks an audience from its words ("student", "staff email"), against PostgreSQL with
// the Next.js cache and request calls stubbed: the two tiers, the bare audience word, the guides
// left out, a chosen Audience filter, limits, prefixes, synonyms and Search insights.
import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { submitSearch } from "@/app/search/actions";
import type { ArticleAudience } from "@/lib/article-audience";
import { searchArticles, searchGuides, type SearchResult } from "@/lib/data/search";
import { resetSearchMissCaps } from "@/lib/data/search-insights";
import { queryRows } from "@/lib/postgres";
import { createArticle, createTopic } from "./fixtures";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn(), updateTag: vi.fn(), revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "198.51.100.77" }) }));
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

let topicSlug: string;

beforeEach(async () => {
  topicSlug = await createTopic();
});

/** A published guide with this title and audience; the body repeats the title unless given. */
async function guide(title: string, audience: ArticleAudience, bodyText = title) {
  const { slug } = await createArticle({ topicSlug, title, bodyText });
  await queryRows("UPDATE articles SET audience = $2 WHERE slug = $1", [slug, audience]);
  return slug;
}

const slugs = (results: SearchResult[]) => results.map(({ slug }) => slug);

/** Whether every guide for the audience comes before every guide for everyone, and nothing else is listed. */
function inTiers(results: SearchResult[], audience: ArticleAudience) {
  const order = results.map((result) => result.audience);
  const firstEveryone = order.indexOf("everyone");
  return order.every((value, index) => (firstEveryone === -1 || index < firstEveryone ? value === audience : value === "everyone"));
}

describe("searchGuides", () => {
  it("lists the tagged guides matching the rest of the search, then guides for everyone, leaving out the other audience's", async () => {
    const term = word();
    const tagged = await guide(`${term} laptop loans`, "students");
    const everyone = await guide(`${term} wifi`, "everyone");
    const staff = await guide(`${term} projector`, "faculty_staff");
    // Matches only the whole search, through the audience word: a guide for everyone about students.
    const mentionsStudents = await guide(`Student ${word()} services`, "everyone");
    const otherStudents = await guide(`${word()} lockers`, "students");

    const { results, inferredAudience } = await searchGuides(`students ${term}`, 500);
    expect(inferredAudience).toBe("students");
    expect(results[0].slug).toBe(tagged);
    expect(slugs(results)).toEqual(expect.arrayContaining([tagged, everyone, mentionsStudents]));
    expect(slugs(results)).not.toContain(staff);
    // A guide tagged for students that doesn't match the rest isn't listed.
    expect(slugs(results)).not.toContain(otherStudents);
    expect(inTiers(results, "students")).toBe(true);
    // Within the second tier, the usual relevance: the guide matching the rest comes first.
    expect(slugs(results).indexOf(everyone)).toBeLessThan(slugs(results).indexOf(mentionsStudents));
    expect(new Set(slugs(results)).size).toBe(results.length);
  });

  it("does the same for faculty and staff words, and finds half-typed words in the first tier", async () => {
    const term = word();
    const staff = await guide(`${term} email signatures`, "faculty_staff");
    const everyone = await guide(`${term} email on phones`, "everyone");
    const students = await guide(`${term} email for classes`, "students");

    for (const query of [`faculty ${term}`, `${term} staff`, `employees' ${term}`, `faculty and staff ${term}`, `faculty-staff ${term}`]) {
      const { results, inferredAudience } = await searchGuides(query, 50);
      expect(inferredAudience, query).toBe("faculty_staff");
      expect(slugs(results).slice(0, 2), query).toEqual([staff, everyone]);
      expect(slugs(results), query).not.toContain(students);
    }
    // The prefix search: "zqab" finds "zqabcdefgh email signatures".
    const { results } = await searchGuides(`staff ${term.slice(0, 6)}`, 50);
    expect(slugs(results).slice(0, 2)).toEqual([staff, everyone]);
  });

  it("lists every guide tagged for the audience for a bare audience word, then the guides for everyone that mention it", async () => {
    const term = word();
    const borrow = await guide(`${term} borrow a laptop`, "students");
    const print = await guide(`${term} print a paper`, "students");
    const draft = await guide(`${term} draft guide`, "students");
    await queryRows("UPDATE articles SET published = false WHERE slug = $1", [draft]);
    const mentions = await guide(`${term} campus services`, "everyone", "Help for every student on campus.");
    const silent = await guide(`${term} campus map`, "everyone");
    const staff = await guide(`${term} payroll for students`, "faculty_staff");

    const { results, inferredAudience } = await searchGuides("student", 500);
    expect(inferredAudience).toBe("students");
    expect(inTiers(results, "students")).toBe(true);
    // Every published guide for students, in title order, whatever its words.
    const tier1 = results.filter((result) => result.audience === "students");
    const [{ count }] = await queryRows<{ count: number }>(
      "SELECT count(*)::integer AS count FROM articles WHERE published AND audience = 'students'",
    );
    expect(tier1).toHaveLength(count);
    expect(slugs(tier1).indexOf(borrow)).toBeLessThan(slugs(tier1).indexOf(print));
    expect(slugs(tier1)).not.toContain(draft);
    // Only the guides for everyone that match the word, not every guide for everyone.
    expect(slugs(results)).toContain(mentions);
    expect(slugs(results)).not.toContain(silent);
    expect(slugs(results)).not.toContain(staff);

    // "for students" is the bare word too.
    const forStudents = await searchGuides("for students", 500);
    expect(forStudents.inferredAudience).toBe("students");
    expect(slugs(forStudents.results.filter((result) => result.audience === "students"))).toEqual(slugs(tier1));
  });

  it("never lets the guides for everyone push out the first tier, and keeps to the limit", async () => {
    const term = word();
    const tagged = [await guide(`${term} alpha`, "students"), await guide(`${term} beta`, "students"), await guide(`${term} gamma`, "students")];
    for (const name of ["one", "two", "three"]) await guide(`${term} ${term} ${name}`, "everyone");

    const two = await searchGuides(`student ${term}`, 2);
    expect(two.results).toHaveLength(2);
    expect(two.results.every((result) => result.audience === "students")).toBe(true);
    const four = await searchGuides(`student ${term}`, 4);
    expect(four.results).toHaveLength(4);
    expect(slugs(four.results).slice(0, 3).sort()).toEqual([...tagged].sort());
    expect(four.results[3].audience).toBe("everyone");

    const bare = await searchGuides("student", 2);
    expect(bare.results).toHaveLength(2);
    expect(bare.results.every((result) => result.audience === "students")).toBe(true);
  });

  it("searches as typed, with no audience picked, for a chosen filter, All included", async () => {
    const term = word();
    const students = await guide(`${term} lab hours`, "students");
    const staff = await guide(`${term} lab booking`, "faculty_staff");
    const everyone = await guide(`${term} lab map`, "everyone");

    const all = await searchGuides(`student ${term}`, 50, "all");
    expect(all.inferredAudience).toBeNull();
    expect(slugs(all.results)).toEqual(expect.arrayContaining([students, staff, everyone]));
    expect(all.results).toEqual(await searchArticles(`student ${term}`, 50));

    // The filter wins over the words: Faculty and staff, though the search says "student".
    const filtered = await searchGuides(`student ${term}`, 50, "faculty-staff");
    expect(filtered.inferredAudience).toBeNull();
    expect(slugs(filtered.results)).toEqual(expect.arrayContaining([staff, everyone]));
    expect(slugs(filtered.results)).not.toContain(students);

    // Both audiences named, or the word in quotes: nothing is picked.
    const both = await searchGuides(`students staff ${term}`, 50);
    expect(both.inferredAudience).toBeNull();
    expect(slugs(both.results)).toEqual(expect.arrayContaining([students, staff, everyone]));
    const quoted = await searchGuides(`"student" ${term}`, 50);
    expect(quoted).toEqual({ results: await searchArticles(`"student" ${term}`, 50), inferredAudience: null, taggedLeftOut: false, otherLeftOut: false });
    // Nothing typed, nothing searched.
    expect(await searchGuides("   ")).toEqual({ results: [], inferredAudience: null, taggedLeftOut: false, otherLeftOut: false });
  });

  it("reads a search of the audience word and exclusions as the bare word, not every guide without the excluded words", async () => {
    const [term, excluded] = [word(), word()];
    const lockers = await guide(`${term} lockers`, "students");
    const taggedExcluded = await guide(`${term} ${excluded} client`, "students");
    const mentions = await guide(`${term} services desk`, "everyone", "Help for every student on campus.");
    const mentionsExcluded = await guide(`${term} ${excluded} client desk`, "everyone", "Help for every student.");
    const unrelated = await guide(`${term} campus map`, "everyone");
    const staff = await guide(`${term} payroll`, "faculty_staff", "Every student worker's payroll.");

    for (const query of [`student -${excluded}`, `student - ${excluded}`, `students -"${excluded} client"`, `for students -${excluded} -zqnothing`]) {
      const { results, inferredAudience } = await searchGuides(query, 500);
      expect(inferredAudience, query).toBe("students");
      expect(inTiers(results, "students"), query).toBe(true);
      // Tagged guides without the excluded words, as for the bare word...
      expect(slugs(results), query).toContain(lockers);
      expect(slugs(results), query).not.toContain(taggedExcluded);
      // ...then guides for everyone matching the whole search: those that mention students, not
      // every guide for everyone that lacks the excluded word.
      expect(slugs(results), query).toContain(mentions);
      expect(slugs(results), query).not.toContain(mentionsExcluded);
      expect(slugs(results), query).not.toContain(unrelated);
      expect(slugs(results), query).not.toContain(staff);
      const everyone = results.filter((result) => result.audience === "everyone");
      expect(slugs(everyone), query).toEqual(slugs(await searchArticles(query, 500, "students")).filter((slug) => everyone.some((hit) => hit.slug === slug)));
    }

    // The same for faculty and staff, and with the limit kept.
    const staffExcluded = await searchGuides(`staff -${excluded}`, 3);
    expect(staffExcluded.results.length).toBeLessThanOrEqual(3);
    expect(slugs(staffExcluded.results)).not.toContain(unrelated);
    // An excluded word search ignores ("-the") leaves nothing out.
    expect(slugs((await searchGuides("student -the", 500)).results)).toContain(taggedExcluded);
  });

  it("finds nothing for a search of only exclusions, not every guide without the excluded words", async () => {
    const [term, excluded] = [word(), word()];
    const lockers = await guide(`${term} lockers`, "everyone");
    const forStudents = await guide(`${term} laptop loans`, "students");
    // Before, each of these listed every published guide without the word, these two included.
    for (const query of [`-${excluded}`, `the -${excluded}`, `- ${excluded}`, `-"${excluded} client"`, "-student", `-${excluded} -zqnothing`]) {
      expect(await searchArticles(query, 500), query).toEqual([]);
      expect(await searchArticles(query, 500, "students"), query).toEqual([]);
      expect(await searchGuides(query, 500), query).toEqual({ results: [], inferredAudience: null, taggedLeftOut: false, otherLeftOut: false });
    }
    // A word to look for besides the exclusion searches as usual.
    expect(slugs(await searchArticles(`${term} -${excluded}`, 500)).sort()).toEqual([lockers, forStudents].sort());
  });

  it("says what the audience left out: guides tagged for it matching only its word, and the other audience's", async () => {
    const [term, other] = [word(), word()];
    // "faculty <term>": no faculty guide says <term>, but this one says "faculty".
    const facultyOnly = await guide(`Faculty ${word()} office hours`, "faculty_staff");
    const everyoneTerm = await guide(`${term} campus tour`, "everyone");

    const some = await searchGuides(`faculty ${term}`, 50);
    expect(slugs(some.results)).toContain(everyoneTerm);
    expect(slugs(some.results)).not.toContain(facultyOnly);
    expect(some.results.some((result) => result.audience === "faculty_staff")).toBe(false);
    expect(some).toMatchObject({ inferredAudience: "faculty_staff", taggedLeftOut: true, otherLeftOut: false });

    // Only the other audience's guide matches: that is what was left out. "employees", which no
    // test's guide says, so the whole search finds only that guide.
    await guide(`${other} course registration`, "students");
    expect(await searchGuides(`employees ${other}`, 50)).toMatchObject({ results: [], taggedLeftOut: false, otherLeftOut: true });

    // Nothing matches for anyone: nothing was left out.
    expect(await searchGuides(`employees ${word()}`, 50)).toMatchObject({ results: [], taggedLeftOut: false, otherLeftOut: false });

    // A tagged guide is listed, so nothing more is looked up.
    const tagged = await guide(`${term} faculty lounge`, "faculty_staff");
    const listed = await searchGuides(`faculty ${term}`, 50);
    expect(listed.results[0].slug).toBe(tagged);
    expect(listed).toMatchObject({ taggedLeftOut: false, otherLeftOut: false });
  });

  it("looks up synonyms for the rest of the search, and the whole search's for the guides for everyone", async () => {
    const [typed, synonym, learner] = [word(), word(), word()];
    const groups = await queryRows<{ id: string }>(
      "INSERT INTO search_synonym_groups (terms) VALUES ($1), ($2) RETURNING id::text",
      [[typed, synonym], ["student", learner]],
    );
    try {
      const tagged = await guide(`${synonym} accounts`, "students");
      const everyone = await guide(`${synonym} passwords`, "everyone");
      const staff = await guide(`${synonym} records`, "faculty_staff");
      const { results } = await searchGuides(`students ${typed}`, 8);
      expect(results[0].slug).toBe(tagged);
      expect(slugs(results)).toContain(everyone);
      expect(slugs(results)).not.toContain(staff);

      // A group with an audience word in it: "student" still picks the audience, and the group's
      // other terms find guides for everyone. Typing the other term searches as usual.
      const learnerEveryone = await guide(`${learner} portal`, "everyone");
      const learnerStaff = await guide(`${learner} reports`, "faculty_staff");
      const bare = await searchGuides("student", 500);
      expect(slugs(bare.results)).toContain(learnerEveryone);
      expect(slugs(bare.results)).not.toContain(learnerStaff);
      const plain = await searchGuides(learner, 8);
      expect(plain.inferredAudience).toBeNull();
      // Its own matches first, then the group's, "student" included, for every audience.
      expect(slugs(plain.results).slice(0, 2).sort()).toEqual([learnerEveryone, learnerStaff].sort());
    } finally {
      await queryRows("DELETE FROM search_synonym_groups WHERE id = ANY($1::bigint[])", [groups.map(({ id }) => id)]);
    }
  });
});

describe("Search insights for searches that pick an audience", () => {
  // The database's Connecticut day, the one the app records misses under outside the moment around midnight.
  const today = "(statement_timestamp() AT TIME ZONE 'America/New_York')::date";

  async function submit(query: string, audience?: string) {
    const form = new FormData();
    form.set("q", query);
    if (audience) form.set("audience", audience);
    await expect(submitSearch(form)).rejects.toThrow(/^redirect /);
  }

  async function recorded(label: string) {
    const rows = await queryRows("SELECT 1 FROM search_no_result_daily WHERE query_date = " + today + " AND query = $1", [label]);
    return rows.length > 0;
  }

  beforeEach(async () => {
    await queryRows("TRUNCATE search_no_result_daily");
    resetSearchMissCaps();
  });

  it("records no miss when the words list tagged guides that the plain search doesn't find", async () => {
    // No guide says "employee", but a guide for faculty and staff is listed for it.
    expect(await searchArticles("employee", 51)).toEqual([]);
    await guide(`${word()} timesheets`, "faculty_staff");
    expect((await searchGuides("employee", 1)).results).toHaveLength(1);
    await submit("employee");
    expect(await recorded("employee")).toBe(false);
    // The bare word with an exclusion lists them too, so it isn't a miss either.
    const excluded = `employee -${word()}`;
    expect((await searchGuides(excluded, 1)).results).toHaveLength(1);
    await submit(excluded);
    expect(await recorded(excluded)).toBe(false);
  });

  it("records a miss when neither search finds anything", async () => {
    const term = word();
    await submit(`employees ${term}`);
    expect(await recorded(`employees ${term}`)).toBe(true);
    await submit(term);
    expect(await recorded(term)).toBe(true);
  });

  it("records a search of only exclusions, which finds nothing, with its excluded words", async () => {
    const term = word();
    await submit(`-${term}`);
    expect(await recorded(`-${term}`)).toBe(true);
    await submit(`the -${term}`);
    expect(await recorded(`the -${term}`)).toBe(true);
    // A word to look for with an exclusion is recorded only when that search finds nothing.
    await guide(`${term} setup`, "everyone");
    await submit(`${term} -${word()}`);
    expect(await queryRows("SELECT 1 FROM search_no_result_daily WHERE query LIKE $1", [`${term} -%`])).toEqual([]);
  });

  it("records no miss when only the other audience's guides answer", async () => {
    const term = word();
    await guide(`${term} grading`, "faculty_staff");
    expect((await searchGuides(`students ${term}`, 50)).results.map((result) => result.audience)).not.toContain("faculty_staff");
    await submit(`students ${term}`);
    await submit(`students ${term}`, "students");
    expect(await recorded(`students ${term}`)).toBe(false);
  });
});
