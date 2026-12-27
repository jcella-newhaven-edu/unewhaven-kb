import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { getAllArticles } from "@/lib/data/articles";
import { getTopics } from "@/lib/data/topics";
import { browseFocus, browseStyles as styles } from "../browse-styles";
import { groupGuides } from "./guide-groups";
import TopicBrowser, { TOPICS_HEADING_ID } from "./topic-browser";
import TopicsBreadcrumbs from "./topics-breadcrumbs";

export const metadata: Metadata = { title: "Topics" };

export default function TopicsPage() {
  return (
    <main className={styles.shell}>
      <TopicsBreadcrumbs />
      {/* tabIndex: takes focus when a link on a topic's page leads back here. */}
      <h1 id={TOPICS_HEADING_ID} tabIndex={-1} className={`${styles.heading} rounded-sm ${browseFocus}`}>Topics</h1>
      <p className={styles.intro}>Every published guide, grouped by topic.</p>

      <Suspense fallback={<p className={styles.status}>Loading guides…</p>}>
        <EveryTopic />
      </Suspense>
    </main>
  );
}

// Rendered at request time, so the list never comes from the build.
async function EveryTopic() {
  await connection();
  const [topics, articles] = await Promise.all([getTopics(), getAllArticles()]);
  return <TopicBrowser groups={groupGuides(topics, articles)} />;
}
