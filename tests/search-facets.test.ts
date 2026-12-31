import { describe, expect, it } from "vitest";
import {
  activeFilterCount,
  audienceChoiceHref,
  audienceFacets,
  parseTopicParam,
  refinedSearchHref,
  resolveTopicFilter,
  selectedAudience,
  topicChoiceHref,
  topicFacets,
  topicFilterSlugs,
} from "@/lib/search-facets";

const topics = [
  { slug: "network", title: "Wi-Fi and network", icon: "wifi", parentSlug: null },
  { slug: "vpn", title: "VPN", icon: "lock-closed", parentSlug: "network" },
  { slug: "eduroam", title: "eduroam", icon: "wifi", parentSlug: "network" },
  { slug: "accounts", title: "Accounts and passwords", icon: "key", parentSlug: null },
  { slug: "email", title: "Email and calendar", icon: "envelope", parentSlug: null },
  // A subtopic whose parent is gone: counted nowhere.
  { slug: "orphan", title: "Orphan", icon: "book-open", parentSlug: "missing" },
];

describe("parseTopicParam", () => {
  it("takes the first ?topic= value, and none for empty or missing", () => {
    expect(parseTopicParam("network")).toBe("network");
    expect(parseTopicParam(["accounts", "network"])).toBe("accounts");
    expect(parseTopicParam("")).toBeNull();
    expect(parseTopicParam([])).toBeNull();
    expect(parseTopicParam(undefined)).toBeNull();
  });
});

describe("resolveTopicFilter", () => {
  it("finds a top-level topic, a subtopic's topic, and nothing for an unknown slug", () => {
    expect(resolveTopicFilter("network", topics)?.slug).toBe("network");
    expect(resolveTopicFilter("vpn", topics)?.slug).toBe("network");
    expect(resolveTopicFilter("nope", topics)).toBeNull();
    expect(resolveTopicFilter("orphan", topics)).toBeNull();
    expect(resolveTopicFilter(null, topics)).toBeNull();
    // Slugs are matched exactly, never as patterns.
    expect(resolveTopicFilter("net%", topics)).toBeNull();
  });
});

describe("topicFilterSlugs", () => {
  it("is the topic's slug and its subtopics'", () => {
    expect(topicFilterSlugs(topics[0], topics)).toEqual(["network", "vpn", "eduroam"]);
    expect(topicFilterSlugs(topics[3], topics)).toEqual(["accounts"]);
  });
});

describe("topicFacets", () => {
  const results = [{ slug: "a" }, { slug: "b" }, { slug: "c" }];
  const memberships = [
    { articleSlug: "a", topicSlug: "vpn" },
    { articleSlug: "a", topicSlug: "eduroam" },
    { articleSlug: "a", topicSlug: "accounts" },
    { articleSlug: "b", topicSlug: "network" },
    { articleSlug: "c", topicSlug: "orphan" },
    { articleSlug: "c", topicSlug: "deleted-topic" },
    // Not in the results: not counted.
    { articleSlug: "z", topicSlug: "email" },
  ];

  it("counts each guide once per top-level topic, subtopics included, in the topics' order", () => {
    expect(topicFacets(results, memberships, topics)).toEqual([
      { slug: "network", title: "Wi-Fi and network", icon: "wifi", count: 2 },
      { slug: "accounts", title: "Accounts and passwords", icon: "key", count: 1 },
    ]);
  });

  it("keeps the chosen topic, at 0, when none of the results is in it", () => {
    expect(topicFacets(results, memberships, topics, "email").map(({ slug, count }) => [slug, count])).toEqual([
      ["network", 2], ["accounts", 1], ["email", 0],
    ]);
  });

  it("lists nothing for no results", () => {
    expect(topicFacets([], memberships, topics)).toEqual([]);
  });

  it("shows the chosen topic's count as the number listed for it, when given", () => {
    // The counted results are only the first of a capped search: Accounts has 1 of them, but its own search lists 30.
    expect(topicFacets(results, memberships, topics, "accounts", 30).map(({ slug, count }) => [slug, count])).toEqual([
      ["network", 2], ["accounts", 30],
    ]);
    expect(topicFacets(results, memberships, topics, "email", 4).map(({ slug, count }) => [slug, count])).toEqual([
      ["network", 2], ["accounts", 1], ["email", 4],
    ]);
    // No chosen topic: nothing is replaced.
    expect(topicFacets(results, memberships, topics, null, 30).map(({ count }) => count)).toEqual([2, 1]);
  });
});

describe("audienceFacets", () => {
  const everyAudience = [
    { audience: "everyone" as const },
    { audience: "students" as const },
    { audience: "faculty_staff" as const },
    { audience: "faculty_staff" as const },
    {},
  ];

  it("counts each choice from the search for every audience: everyone's guides plus its group's", () => {
    expect(audienceFacets("all", 5, everyAudience)).toEqual([
      { value: "all", label: "All", count: 5 },
      { value: "students", label: "Students", count: 3 },
      { value: "faculty-staff", label: "Faculty and staff", count: 4 },
    ]);
  });

  it("gives the chosen one the count the page lists", () => {
    expect(audienceFacets("students", 7, everyAudience).map(({ count }) => count)).toEqual([5, 7, 4]);
  });
});

describe("selectedAudience", () => {
  it("is the chosen filter, else the audience the words picked, else All", () => {
    expect(selectedAudience("faculty-staff", "students")).toBe("faculty-staff");
    expect(selectedAudience("all", "students")).toBe("all");
    expect(selectedAudience(null, "students")).toBe("students");
    expect(selectedAudience(null, "faculty_staff")).toBe("faculty-staff");
    expect(selectedAudience(null, null)).toBe("all");
  });
});

describe("the choices' addresses", () => {
  it("keep the search, the topic and the Audience filter, leaving out what isn't chosen", () => {
    expect(refinedSearchHref("vpn", null, null)).toBe("/search?q=vpn");
    expect(refinedSearchHref("vpn", "students", "network")).toBe("/search?q=vpn&audience=students&topic=network");
    expect(refinedSearchHref("", null, "network")).toBe("/search?topic=network");
    expect(refinedSearchHref("a&b", null, "x y")).toBe("/search?q=a%26b&topic=x+y");
  });

  it("send All to ?audience=all only when the words would pick an audience", () => {
    expect(audienceChoiceHref("vpn", "all", "network")).toBe("/search?q=vpn&topic=network");
    expect(audienceChoiceHref("student vpn", "all", null)).toBe("/search?q=student+vpn&audience=all");
    expect(audienceChoiceHref("students vpn", "all", null)).toBe("/search?q=students+vpn&audience=all");
    expect(audienceChoiceHref("vpn", "all", null)).toBe("/search?q=vpn");
    expect(audienceChoiceHref("vpn", "faculty-staff", null)).toBe("/search?q=vpn&audience=faculty-staff");
  });

  it("change the topic and keep the Audience filter as the address has it", () => {
    expect(topicChoiceHref("student vpn", null, "accounts")).toBe("/search?q=student+vpn&topic=accounts");
    expect(topicChoiceHref("vpn", "all", null)).toBe("/search?q=vpn&audience=all");
  });
});

describe("activeFilterCount", () => {
  it("counts an Audience choice other than All and a topic", () => {
    expect(activeFilterCount("all", null)).toBe(0);
    expect(activeFilterCount("students", null)).toBe(1);
    expect(activeFilterCount("faculty-staff", "network")).toBe(2);
    expect(activeFilterCount("all", "network")).toBe(1);
  });
});
