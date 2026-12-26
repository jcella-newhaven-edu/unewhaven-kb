// Shapes the All guides page: every published guide grouped by topic and subtopic, and the topic
// chosen with ?topic=. Pure functions with no server imports, so they can be tested directly.
import { guideHref } from "./guides-href";

export type GuideLink = { slug: string; title: string; href: string };

export type SubtopicGroup = { slug: string; title: string; icon: string; description: string; guides: GuideLink[] };

export type TopicGroup = {
  slug: string;
  title: string;
  icon: string;
  description: string;
  /** Guides filed on the topic itself and in none of its subtopics. */
  ownGuides: GuideLink[];
  /** In display order, including subtopics with no guides (see visibleTopics). */
  subtopics: SubtopicGroup[];
  /** Every guide in the topic or any of its subtopics, once each. */
  allGuides: GuideLink[];
};

export type GuideGroups = {
  topics: TopicGroup[];
  /** Guides none of whose topics is in the topic tree, so every guide is still listed somewhere. */
  otherGuides: GuideLink[];
  /** Distinct published guides: a guide listed under several topics counts once. */
  total: number;
};

type TreeSubtopic = { slug: string; title: string; icon: string; description: string };
type TreeTopic = TreeSubtopic & { subtopics: TreeSubtopic[] };
type GuideInput = { slug: string; title: string; topicSlugs: readonly string[] };

/**
 * Groups guides under the topic tree (top-level topics in display order, each with its subtopics).
 * Guides keep the order they are given in (A to Z from the database) inside every group.
 */
export function groupGuides(tree: readonly TreeTopic[], guides: readonly GuideInput[]): GuideGroups {
  const unique = [...new Map(guides.map((guide) => [guide.slug, guide])).values()];
  const order = new Map(unique.map((guide, index) => [guide.slug, index]));
  const byTopic = new Map<string, GuideLink[]>();
  for (const guide of unique) {
    const link = { slug: guide.slug, title: guide.title, href: guideHref(guide.slug) };
    for (const topicSlug of new Set(guide.topicSlugs)) {
      const list = byTopic.get(topicSlug);
      if (list) list.push(link);
      else byTopic.set(topicSlug, [link]);
    }
  }
  const inTopic = (slug: string) => byTopic.get(slug) ?? [];

  const listed = new Set<string>();
  const topics = tree.map((topic): TopicGroup => {
    const subtopics = topic.subtopics.map((s) => ({
      slug: s.slug, title: s.title, icon: s.icon, description: s.description, guides: inTopic(s.slug),
    }));
    const inSubtopics = new Set(subtopics.flatMap((s) => s.guides.map((g) => g.slug)));
    const filedHere = inTopic(topic.slug);
    const allGuides = [...new Map([...filedHere, ...subtopics.flatMap((s) => s.guides)].map((g) => [g.slug, g])).values()]
      .sort((a, b) => order.get(a.slug)! - order.get(b.slug)!);
    for (const guide of allGuides) listed.add(guide.slug);
    return {
      slug: topic.slug,
      title: topic.title,
      icon: topic.icon,
      description: topic.description,
      ownGuides: filedHere.filter((g) => !inSubtopics.has(g.slug)),
      subtopics,
      allGuides,
    };
  });

  const otherGuides = unique
    .filter((guide) => !listed.has(guide.slug))
    .map((guide) => ({ slug: guide.slug, title: guide.title, href: guideHref(guide.slug) }));
  return { topics, otherGuides, total: unique.length };
}


export type Selection<T, S> =
  | { kind: "all" }
  | { kind: "topic"; topic: T }
  | { kind: "subtopic"; topic: T; subtopic: S }
  /** ?topic= names no topic in the tree: every guide is shown, with a message. */
  | { kind: "unknown"; slug: string };

/** The topic or subtopic that ?topic= names. No value, or an empty one, means all guides. */
export function selectTopic<T extends { slug: string; subtopics: readonly { slug: string }[] }>(
  tree: readonly T[],
  slug: string | undefined,
): Selection<T, T["subtopics"][number]> {
  if (!slug) return { kind: "all" };
  for (const topic of tree) {
    if (topic.slug === slug) return { kind: "topic", topic };
    const subtopic = topic.subtopics.find((s) => s.slug === slug);
    if (subtopic) return { kind: "subtopic", topic, subtopic };
  }
  return { kind: "unknown", slug };
}

/** The chosen topic, outermost first: [] for none, [topic] or [topic, subtopic]. For breadcrumbs and page titles. */
export function selectionTrail<T, S>(selection: Selection<T, S>): (T | S)[] {
  if (selection.kind === "topic") return [selection.topic];
  if (selection.kind === "subtopic") return [selection.topic, selection.subtopic];
  return [];
}

/**
 * The topics to show, in the sidebar and in the list: topics and subtopics with no published
 * guides are left out, since they'd only lead to an empty list, unless they are the one chosen
 * (someone may follow a link to a topic before its first guide is published).
 */
export function visibleTopics(topics: readonly TopicGroup[], selection: Selection<TopicGroup, SubtopicGroup>): TopicGroup[] {
  const chosenTopic = selection.kind === "topic" || selection.kind === "subtopic" ? selection.topic.slug : undefined;
  const chosenSubtopic = selection.kind === "subtopic" ? selection.subtopic.slug : undefined;
  return topics
    .filter((topic) => topic.allGuides.length > 0 || topic.slug === chosenTopic)
    .map((topic) => ({
      ...topic,
      subtopics: topic.subtopics.filter((s) => s.guides.length > 0 || s.slug === chosenSubtopic),
    }));
}

/** The first value of a search parameter that may be repeated (?topic=a&topic=b). */
export function firstParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export const guideCount = (n: number) => `${n} ${n === 1 ? "guide" : "guides"}`;
