import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getAllArticles } from "@/lib/data/articles";
import { getTopics } from "@/lib/data/topics";
import { browseStyles as styles } from "../../browse-styles";
import { groupGuides, selectionTrail, selectTopic } from "../guide-groups";
import TopicBrowser from "../topic-browser";
import TopicsBreadcrumbs from "../topics-breadcrumbs";

/** The topic or subtopic the address names, outermost first: [topic] or [topic, subtopic]; [] if there's none. */
async function chosenTrail(params: PageProps<"/topics/[topic]">["params"]) {
  await connection();
  const [{ topic: slug }, topics] = await Promise.all([params, getTopics()]);
  return selectionTrail(selectTopic(topics, slug));
}

// Topics render at request time, so the build needs no database. proxy.ts sends a 404 for unknown topics.
export async function generateMetadata({ params }: PageProps<"/topics/[topic]">): Promise<Metadata> {
  const topic = (await chosenTrail(params)).at(-1);
  return topic ? { title: topic.title, ...(topic.description && { description: topic.description }) } : {};
}

/**
 * One topic or subtopic: the Topics page with it chosen in the topic list, its name as the H1 and
 * its guides alone. Everything comes from the same request-time data, so the whole page is one
 * Suspense boundary.
 */
export default function TopicPage({ params }: PageProps<"/topics/[topic]">) {
  return (
    <main className={styles.shell}>
      <Suspense fallback={<p className={styles.status}>Loading topic…</p>}>
        <ChosenTopic params={params} />
      </Suspense>
    </main>
  );
}

async function ChosenTopic({ params }: Pick<PageProps<"/topics/[topic]">, "params">) {
  await connection();
  const [{ topic: slug }, topics, articles] = await Promise.all([params, getTopics(), getAllArticles()]);
  const groups = groupGuides(topics, articles);
  const trail = selectionTrail(selectTopic(groups.topics, slug));
  if (trail.length === 0) notFound();

  return (
    <>
      <TopicsBreadcrumbs trail={trail} />
      <TopicBrowser groups={groups} selectedSlug={slug} />
    </>
  );
}
