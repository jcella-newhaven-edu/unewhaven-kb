import { describe, expect, it } from "vitest";
import { topicTree } from "@/app/admin/topics/topic-tree";

type T = { slug: string; title: string; parentSlug: string | null; sortOrder: number };
const topic = (slug: string, sortOrder: number, parentSlug: string | null = null, title = slug): T => ({ slug, title, parentSlug, sortOrder });
const order = (topics: T[]) => topicTree(topics).map(({ topic, depth }) => `${"-".repeat(depth)}${topic.slug}`);

describe("topicTree", () => {
  it("puts each topic's subtopics right under it, even when a subtopic's sort order is lower", () => {
    expect(order([
      topic("mfa", 1, "accounts"),
      topic("dev", 1),
      topic("accounts", 2),
      topic("resets", 2, "accounts"),
      topic("wifi", 3),
    ])).toEqual(["dev", "accounts", "-mfa", "-resets", "wifi"]);
  });

  it("orders siblings by sort order, then title, then slug", () => {
    expect(order([
      topic("b", 1, null, "Beta"),
      topic("a", 1, null, "alpha"),
      topic("z", 0, null, "Zulu"),
      topic("item-10", 2, null, "Item 10"),
      topic("item-9", 2, null, "Item 9"),
    ])).toEqual(["z", "a", "b", "item-9", "item-10"]);
  });

  it("nests deeper levels with their depth", () => {
    expect(topicTree([topic("c", 1, "b"), topic("a", 1), topic("b", 1, "a")]).map(({ topic, depth }) => [topic.slug, depth]))
      .toEqual([["a", 0], ["b", 1], ["c", 2]]);
  });

  it("shows a topic whose parent is missing at the top level", () => {
    expect(order([topic("orphan", 1, "deleted"), topic("top", 2)])).toEqual(["orphan", "top"]);
  });

  it("lists every topic once even if parents form a loop", () => {
    expect(order([topic("top", 1), topic("x", 2, "y"), topic("y", 1, "x"), topic("self", 3, "self")]))
      .toEqual(["top", "self", "y", "-x"]);
  });
});
