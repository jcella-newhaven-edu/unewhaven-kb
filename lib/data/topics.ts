import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { queryRows } from "@/lib/postgres";

// A subtopic is a topic whose parentSlug names its parent topic.
// Only two levels: a subtopic can't have subtopics of its own.
export type Topic = {
  slug: string;
  title: string;
  icon: string;
  description: string;
  order: number; // lower numbers are listed first, among topics with the same parent
  parentSlug: string | null; // null for a top-level topic
};

export type TopicWithCount = Topic & { articleCount: number };

/** A top-level topic with its subtopics. articleCount includes the subtopics' articles. */
export type TopicTree = TopicWithCount & { subtopics: TopicWithCount[] };

const topicFields = `slug, title, icon, description, sort_order AS "order", NULLIF(parent_slug, '') AS "parentSlug"`;

// An entry that expires at once is not stored, so it adds nothing to the in-memory cache.
const notCached = { revalidate: 0, expire: 0 };

/** One topic or subtopic, or null if it doesn't exist. */
export async function getTopic(slug: string) {
  "use cache";
  // Only found topics are cached, so made-up slugs from URLs can't push real pages out of the cache.
  if (slug.includes("\0")) {
    cacheLife(notCached);
    return null;
  }

  const [topic] = await queryRows<Topic>(`SELECT ${topicFields} FROM topics WHERE slug = $1`, [slug]);
  if (!topic) {
    cacheLife(notCached);
    return null;
  }
  cacheLife("days");
  cacheTag("topics", `topic:${slug}`);
  return topic;
}

/** Every topic and subtopic in one flat list, in display order. */
export async function getAllTopics() {
  "use cache";
  cacheLife("days");
  cacheTag("topics");

  return queryRows<Topic>(`SELECT ${topicFields} FROM topics ORDER BY sort_order, title, slug`);
}

/** Top-level topics in display order, each with its subtopics and published-article counts. */
export async function getTopics(): Promise<TopicTree[]> {
  "use cache";
  cacheLife("days");
  // Article changes refresh the counts too.
  cacheTag("topics", "articles");

  const [all, counts] = await Promise.all([
    getAllTopics(),
    queryRows<{ topicSlug: string; articleCount: number }>(
      `WITH published_memberships AS (
         SELECT m.article_slug, m.topic_slug FROM article_topic_memberships m
         JOIN articles a ON a.slug = m.article_slug WHERE a.published
       ), grouped_memberships AS (
         SELECT article_slug, topic_slug FROM published_memberships
         UNION
         SELECT m.article_slug, t.parent_slug FROM published_memberships m
         JOIN topics t ON t.slug = m.topic_slug WHERE NULLIF(t.parent_slug, '') IS NOT NULL
       )
       SELECT topic_slug AS "topicSlug", count(*)::integer AS "articleCount"
       FROM grouped_memberships GROUP BY topic_slug`,
    ),
  ]);

  const countBySlug = new Map(counts.map(({ topicSlug, articleCount }) => [topicSlug, articleCount]));
  const withCount = (t: Topic): TopicWithCount => ({ ...t, articleCount: countBySlug.get(t.slug) ?? 0 });

  return all
    .filter((t) => t.parentSlug === null)
    .map((parent) => {
      const subtopics = all.filter((t) => t.parentSlug === parent.slug).map(withCount);
      return { ...withCount(parent), subtopics };
    });
}

/** Subtopics of a topic, in display order. */
export async function getSubtopics(parentSlug: string) {
  "use cache";
  cacheLife("days");
  cacheTag("topics", `topic:${parentSlug}`);

  return queryRows<Topic>(
    `SELECT ${topicFields} FROM topics WHERE parent_slug = $1 ORDER BY sort_order, title, slug`,
    [parentSlug],
  );
}

/**
 * The topic and, for a subtopic, its parent, outermost first, e.g. [Email, Distribution Lists].
 * Empty if the topic doesn't exist. Used for breadcrumbs.
 */
export async function getTopicTrail(slug: string): Promise<Topic[]> {
  const topic = await getTopic(slug);
  if (!topic) return [];
  const parent = topic.parentSlug ? await getTopic(topic.parentSlug) : null;
  return parent ? [parent, topic] : [topic];
}
