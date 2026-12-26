import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { Breadcrumbs } from "@heroui/react";
import PageBreadcrumbs from "@/components/PageBreadcrumbs";
import { getAllArticles } from "@/lib/data/articles";
import { getTopics } from "@/lib/data/topics";
import { browseStyles as styles } from "../browse-styles";
import AllGuides from "./all-guides";
import { firstParam, groupGuides, selectTopic } from "./guide-groups";

// "Printing · All guides" when ?topic= names a topic. Reading searchParams makes the metadata
// request-time, which cacheComponents allows because the guide list below is request-time too.
export async function generateMetadata({ searchParams }: PageProps<"/articles">): Promise<Metadata> {
  await connection();
  const slug = firstParam((await searchParams).topic);
  if (!slug) return { title: "All guides" };
  const selection = selectTopic(await getTopics(), slug);
  if (selection.kind === "topic") {
    return { title: `${selection.topic.title} · All guides`, description: selection.topic.description || undefined };
  }
  if (selection.kind === "subtopic") {
    return { title: `${selection.subtopic.title} · All guides`, description: selection.subtopic.description || undefined };
  }
  return { title: "All guides" };
}

export default function ArticlesPage({ searchParams }: PageProps<"/articles">) {
  return (
    <main className={styles.shell}>
      <PageBreadcrumbs>
        <Breadcrumbs.Item href="/">Home</Breadcrumbs.Item>
        <Breadcrumbs.Item>All guides</Breadcrumbs.Item>
      </PageBreadcrumbs>

      <h1 className={styles.heading}>All guides</h1>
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
