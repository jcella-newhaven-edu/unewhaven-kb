import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { Breadcrumbs } from "@heroui/react";
import PageBreadcrumbs from "@/components/PageBreadcrumbs";
import { getAllArticles } from "@/lib/data/articles";
import { getAllTopics } from "@/lib/data/topics";
import ArticleList from "../article-list";
import { browseStyles as styles } from "../browse-styles";

export const metadata: Metadata = { title: "All guides" };

export default function ArticlesPage() {
  return (
    <main className={styles.shell}>
      <PageBreadcrumbs>
        <Breadcrumbs.Item href="/">Home</Breadcrumbs.Item>
        <Breadcrumbs.Item>All guides</Breadcrumbs.Item>
      </PageBreadcrumbs>

      <h1 className={styles.heading}>All guides</h1>
      <p className={styles.intro}>Every published guide and how-to, A to Z.</p>

      <Suspense fallback={<p className={styles.status}>Loading guides…</p>}>
        <PublishedGuides />
      </Suspense>
    </main>
  );
}

// Rendered at request time, so the list never comes from the build.
async function PublishedGuides() {
  await connection();
  const [articles, topics] = await Promise.all([getAllArticles(), getAllTopics()]);
  const topicTitles = new Map(topics.map(({ slug, title }) => [slug, title]));

  return articles.length === 0
    ? <p className={styles.status}>No guides published yet.</p>
    : (
      <ArticleList
        articles={articles.map((article) => ({ ...article, topicTitle: topicTitles.get(article.topicSlug) ?? article.topicSlug }))}
        className="mt-6"
      />
    );
}
