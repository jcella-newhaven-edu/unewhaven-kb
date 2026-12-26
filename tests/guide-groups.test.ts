import { describe, expect, it } from "vitest";
import { firstParam, groupGuides, guideCount, selectionTrail, selectTopic, visibleTopics } from "@/app/articles/guide-groups";
import { allGuidesHref, guideHref } from "@/app/articles/guides-href";

const sub = (slug: string) => ({ slug, title: slug.toUpperCase(), icon: "key", description: slug === "mfa" ? "Approve sign-ins." : "" });
const tree = [
  { slug: "accounts", title: "Accounts", icon: "key", description: "Sign in.", subtopics: [sub("mfa"), sub("resets"), sub("empty-sub")] },
  { slug: "printing", title: "Printing", icon: "printer", description: "", subtopics: [] },
  { slug: "unused", title: "Unused", icon: "cloud", description: "", subtopics: [sub("unused-sub")] },
];
// A to Z, as the database returns them.
const guides = [
  { slug: "add-printer", title: "Add a printer", topicSlugs: ["printing"] },
  { slug: "approve", title: "Approve a sign-in", topicSlugs: ["mfa"] },
  { slug: "choose-password", title: "Choose a strong password", topicSlugs: ["accounts"] },
  { slug: "lost-guide", title: "Lost guide", topicSlugs: ["deleted-topic"] },
  { slug: "print-mfa", title: "Print with a sign-in code", topicSlugs: ["printing", "mfa"] },
  { slug: "reset", title: "Reset a password", topicSlugs: ["resets", "accounts"] },
];
const slugs = (list: { slug: string }[]) => list.map((g) => g.slug);

describe("groupGuides", () => {
  const groups = groupGuides(tree, guides);
  const [accounts, printing, unused] = groups.topics;

  it("keeps the topic tree's order and counts each guide once in the total", () => {
    expect(slugs(groups.topics)).toEqual(["accounts", "printing", "unused"]);
    // print-mfa is in two topics but is one guide.
    expect(groups.total).toBe(6);
  });

  it("lists a guide in every topic it's in, A to Z, and once per topic", () => {
    expect(slugs(printing.allGuides)).toEqual(["add-printer", "print-mfa"]);
    expect(slugs(accounts.allGuides)).toEqual(["approve", "choose-password", "print-mfa", "reset"]);
  });

  it("puts guides in their subtopics, and guides filed on the topic itself apart, unless a subtopic lists them", () => {
    expect(accounts.subtopics.map((s) => [s.slug, slugs(s.guides)])).toEqual([
      ["mfa", ["approve", "print-mfa"]],
      ["resets", ["reset"]],
      ["empty-sub", []],
    ]);
    // reset is filed on both Accounts and its Password resets subtopic: it's listed under the subtopic only.
    expect(slugs(accounts.ownGuides)).toEqual(["choose-password"]);
  });

  it("keeps each subtopic's description", () => {
    expect(accounts.subtopics.map((s) => s.description)).toEqual(["Approve sign-ins.", "", ""]);
  });

  it("keeps topics with no guides, with empty lists", () => {
    expect(unused.allGuides).toEqual([]);
    expect(unused.subtopics[0].guides).toEqual([]);
  });

  it("lists a guide whose topic isn't in the tree under other guides, so every guide appears", () => {
    expect(slugs(groups.otherGuides)).toEqual(["lost-guide"]);
    const listed = new Set([...groups.topics.flatMap((t) => slugs(t.allGuides)), ...slugs(groups.otherGuides)]);
    expect(listed.size).toBe(groups.total);
  });

  it("links each guide to its page", () => {
    expect(groupGuides(tree, [{ slug: "my guide", title: "Mine", topicSlugs: ["printing"] }]).topics[1].allGuides)
      .toEqual([{ slug: "my guide", title: "Mine", href: "/articles/my%20guide" }]);
  });

  it("counts a guide given twice once", () => {
    expect(groupGuides(tree, [guides[0], guides[0]]).total).toBe(1);
  });

  it("handles no guides at all", () => {
    expect(groupGuides(tree, [])).toMatchObject({ total: 0, otherGuides: [] });
  });
});

describe("selectTopic", () => {
  it("means all guides with no value or an empty one", () => {
    expect(selectTopic(tree, undefined)).toEqual({ kind: "all" });
    expect(selectTopic(tree, "")).toEqual({ kind: "all" });
  });

  it("finds a top-level topic", () => {
    expect(selectTopic(tree, "printing")).toEqual({ kind: "topic", topic: tree[1] });
  });

  it("finds a subtopic with its parent", () => {
    expect(selectTopic(tree, "resets")).toEqual({ kind: "subtopic", topic: tree[0], subtopic: tree[0].subtopics[1] });
  });

  it("reports a slug that isn't in the tree", () => {
    expect(selectTopic(tree, "deleted-topic")).toEqual({ kind: "unknown", slug: "deleted-topic" });
  });
});

describe("selectionTrail", () => {
  const trail = (slug?: string) => selectionTrail(selectTopic(tree, slug)).map((t) => t.slug);

  it("is empty for all guides and for a slug that isn't in the tree", () => {
    expect(trail(undefined)).toEqual([]);
    expect(trail("")).toEqual([]);
    expect(trail("deleted-topic")).toEqual([]);
  });

  it("is the topic alone for a topic", () => {
    expect(trail("printing")).toEqual(["printing"]);
  });

  it("puts a subtopic's parent topic first", () => {
    expect(trail("resets")).toEqual(["accounts", "resets"]);
  });
});

describe("visibleTopics", () => {
  const { topics } = groupGuides(tree, guides);
  const shown = (slug?: string) =>
    visibleTopics(topics, selectTopic(topics, slug)).map((t) => [t.slug, t.subtopics.map((s) => s.slug)]);

  it("leaves out topics and subtopics with no guides", () => {
    expect(shown()).toEqual([["accounts", ["mfa", "resets"]], ["printing", []]]);
    expect(shown("nope")).toEqual(shown());
  });

  it("keeps an empty topic or subtopic when it's the one chosen", () => {
    expect(shown("unused")).toEqual([["accounts", ["mfa", "resets"]], ["printing", []], ["unused", []]]);
    expect(shown("unused-sub")).toEqual([["accounts", ["mfa", "resets"]], ["printing", []], ["unused", ["unused-sub"]]]);
    expect(shown("empty-sub")).toEqual([["accounts", ["mfa", "resets", "empty-sub"]], ["printing", []]]);
  });
});

describe("helpers", () => {
  it("links to the page or one topic, encoding the slug", () => {
    expect(allGuidesHref()).toBe("/articles");
    expect(allGuidesHref("wi-fi & network")).toBe("/articles?topic=wi-fi%20%26%20network");
    expect(guideHref("a/b")).toBe("/articles/a%2Fb");
  });

  it("takes the first of repeated parameters", () => {
    expect(firstParam(["a", "b"])).toBe("a");
    expect(firstParam("a")).toBe("a");
    expect(firstParam(undefined)).toBeUndefined();
  });

  it("says guide or guides", () => {
    expect([guideCount(0), guideCount(1), guideCount(2)]).toEqual(["0 guides", "1 guide", "2 guides"]);
  });
});
