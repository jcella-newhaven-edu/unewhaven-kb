import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { Breadcrumbs } from "@heroui/react";
import PageBreadcrumbs from "@/components/PageBreadcrumbs";
import { getAllArticles } from "@/lib/data/articles";
import { browseStyles as styles } from "../browse-styles";
import { groupByLetter } from "./a-to-z";
import AToZIndex from "./a-to-z-index";

// Old links to /articles?topic=<slug>, from when this page listed guides by topic, are sent on to
// /topics/<slug> by proxy.ts, so this page never reads the query.
export const metadata: Metadata = { title: "A to Z" };

export default function AToZPage() {
  return (
    <main className={styles.shell}>
      <PageBreadcrumbs>
        <Breadcrumbs.Item href="/">Home</Breadcrumbs.Item>
        <Breadcrumbs.Item>A to Z</Breadcrumbs.Item>
      </PageBreadcrumbs>

      <h1 className={styles.heading}>A to Z</h1>
      <p className={styles.intro}>Every published guide in alphabetical order.</p>

      <Suspense fallback={<p className={styles.status}>Loading guides…</p>}>
        <EveryGuide />
      </Suspense>
    </main>
  );
}

// Rendered at request time, so the list never comes from the build.
async function EveryGuide() {
  await connection();
  return <AToZIndex groups={groupByLetter(await getAllArticles())} />;
}
