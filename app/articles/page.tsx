import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { Breadcrumbs } from "@heroui/react";
import { getAllArticles } from "@/lib/data/articles";
import ArticleCardList from "../article-card-list";
import { browseStyles as styles } from "../browse-styles";

export const metadata: Metadata = { title: "All guides" };

export default function ArticlesPage() {
  return (
    <main className={styles.shell}>
      <Breadcrumbs>
        <Breadcrumbs.Item href="/">Home</Breadcrumbs.Item>
        <Breadcrumbs.Item>All guides</Breadcrumbs.Item>
      </Breadcrumbs>

      <h1 className={styles.heading}>All guides</h1>
      <p className={styles.intro}>Every published guide and how-to, A to Z.</p>

      <Suspense fallback={<p className={styles.status}>Loading guides…</p>}>
        <ArticleList />
      </Suspense>
    </main>
  );
}

// Rendered at request time, so the list never comes from the build.
async function ArticleList() {
  await connection();
  const articles = await getAllArticles();

  return articles.length === 0
    ? <p className={styles.status}>No guides published yet.</p>
    : <ArticleCardList articles={articles} className="mt-6" />;
}
