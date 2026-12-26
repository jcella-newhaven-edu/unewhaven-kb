import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { getAllArticles } from "@/lib/data/articles";
import { getTopics } from "@/lib/data/topics";
import { browseFocus, browseStyles as styles } from "../browse-styles";
import AllGuides, { ALL_GUIDES_HEADING_ID } from "./all-guides";
import { firstParam, groupGuides, selectionTrail, selectTopic } from "./guide-groups";
import GuidesBreadcrumbs from "./guides-breadcrumbs";

// "Printing · All guides" when ?topic= names a topic. Reading searchParams makes the metadata
// request-time, which cacheComponents allows because the guide list below is request-time too.
export async function generateMetadata({ searchParams }: PageProps<"/articles">): Promise<Metadata> {
  const current = (await chosenTrail(searchParams)).at(-1);
  return current
    ? { title: `${current.title} · All guides`, ...(current.description && { description: current.description }) }
    : { title: "All guides" };
}

/** The topic ?topic= names, outermost first: [], [topic] or [topic, subtopic]. */
async function chosenTrail(searchParams: PageProps<"/articles">["searchParams"]) {
  await connection();
  const slug = firstParam((await searchParams).topic);
  return slug ? selectionTrail(selectTopic(await getTopics(), slug)) : [];
}

export default function ArticlesPage({ searchParams }: PageProps<"/articles">) {
  return (
    <main className={styles.shell}>
      {/* The shell keeps "Home › All guides"; a chosen topic adds itself once ?topic= is read. */}
      <Suspense fallback={<GuidesBreadcrumbs />}>
        <ChosenTopicBreadcrumbs searchParams={searchParams} />
      </Suspense>

      {/* Takes focus when a topic choice returns to every guide and the chosen link went away with the old list. */}
      <h1 id={ALL_GUIDES_HEADING_ID} tabIndex={-1} className={`${styles.heading} rounded-sm ${browseFocus}`}>All guides</h1>
      <p className={styles.intro}>Every published guide, grouped by topic.</p>

      <Suspense fallback={<p className={styles.status}>Loading guides…</p>}>
        <PublishedGuides searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

// Rendered at request time, so the list never comes from the build. searchParams is read inside
// <Suspense>, so the heading above stays in the static shell.
async function PublishedGuides({ searchParams }: Pick<PageProps<"/articles">, "searchParams">) {
  await connection();
  const [topics, articles, { topic }] = await Promise.all([getTopics(), getAllArticles(), searchParams]);
  return <AllGuides groups={groupGuides(topics, articles)} selectedSlug={firstParam(topic)} />;
}

// Its own boundary, so reading ?topic= leaves the rest of the page in the static shell.
async function ChosenTopicBreadcrumbs({ searchParams }: Pick<PageProps<"/articles">, "searchParams">) {
  return <GuidesBreadcrumbs trail={await chosenTrail(searchParams)} />;
}
