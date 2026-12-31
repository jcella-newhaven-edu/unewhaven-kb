import type { AdminTopic } from "@/lib/admin/articles";

/**
 * Each topic's name in the editor, the publication review and revision history, by slug: a
 * subtopic is "Parent / Title", so two subtopics with the same title under different parents
 * can be told apart.
 */
export function topicLabels(topics: readonly AdminTopic[]): Map<string, string> {
  const titles = new Map(topics.map(({ slug, title }) => [slug, title]));
  return new Map(topics.map(({ slug, title, parentSlug }) => {
    const parent = parentSlug ? titles.get(parentSlug) : undefined;
    return [slug, parent ? `${parent} / ${title}` : title];
  }));
}
