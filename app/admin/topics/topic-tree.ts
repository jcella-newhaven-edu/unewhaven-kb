type TreeTopic = { slug: string; title: string; parentSlug: string | null; sortOrder: number };

const titleCollator = new Intl.Collator("en-US", { numeric: true, sensitivity: "base" });

function bySortOrder(a: TreeTopic, b: TreeTopic) {
  return a.sortOrder - b.sortOrder || titleCollator.compare(a.title, b.title) || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
}

/**
 * Orders topics as a tree: each topic is followed by its subtopics, and siblings are ordered by
 * sort order, then title, as the public site orders them. Each entry has its depth, 0 for a
 * top-level topic. A topic whose parent isn't in the list is shown at the top level, and topics
 * caught in a loop of parents (which the database shouldn't allow) are listed at the end, at the
 * top level, so every topic appears exactly once.
 */
export function topicTree<Topic extends TreeTopic>(topics: readonly Topic[]): { topic: Topic; depth: number }[] {
  const slugs = new Set(topics.map(({ slug }) => slug));
  const children = new Map<string | null, Topic[]>();
  for (const topic of topics) {
    const parent = topic.parentSlug && slugs.has(topic.parentSlug) && topic.parentSlug !== topic.slug ? topic.parentSlug : null;
    children.set(parent, [...(children.get(parent) ?? []), topic]);
  }
  for (const list of children.values()) list.sort(bySortOrder);

  const ordered: { topic: Topic; depth: number }[] = [];
  const seen = new Set<string>();
  const visit = (topic: Topic, depth: number) => {
    if (seen.has(topic.slug)) return;
    seen.add(topic.slug);
    ordered.push({ topic, depth });
    for (const child of children.get(topic.slug) ?? []) visit(child, depth + 1);
  };
  for (const root of children.get(null) ?? []) visit(root, 0);
  for (const topic of topics.toSorted(bySortOrder)) visit(topic, 0);
  return ordered;
}
