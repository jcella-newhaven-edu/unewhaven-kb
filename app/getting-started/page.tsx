import type { Metadata, ResolvingMetadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { Breadcrumbs } from "@heroui/react";
import PageBreadcrumbs from "@/components/PageBreadcrumbs";
import { getGettingStartedGroups } from "@/lib/data/getting-started";
import { gettingStartedHref } from "@/lib/getting-started";
import { pagePreview } from "@/lib/link-previews";
import { browseStyles as styles } from "../browse-styles";
import GroupCards, { GETTING_STARTED_INTRO } from "./group-cards";

export async function generateMetadata(_props: PageProps<"/getting-started">, parent: ResolvingMetadata): Promise<Metadata> {
  const title = "Getting started";
  return {
    title,
    description: GETTING_STARTED_INTRO,
    ...await pagePreview(parent, { url: gettingStartedHref(), title, description: GETTING_STARTED_INTRO }),
  };
}

export default function GettingStartedIndex() {
  return (
    <main className={styles.shell}>
      <PageBreadcrumbs>
        <Breadcrumbs.Item href="/">Home</Breadcrumbs.Item>
        <Breadcrumbs.Item>Getting started</Breadcrumbs.Item>
      </PageBreadcrumbs>

      <h1 className={styles.heading}>Getting started</h1>
      <p className={styles.intro}>{GETTING_STARTED_INTRO}</p>

      <Suspense fallback={<p className={styles.status}>Loading groups…</p>}>
        <Groups />
      </Suspense>
    </main>
  );
}

// Rendered at request time, so the list never comes from the build.
async function Groups() {
  await connection();
  const groups = await getGettingStartedGroups();
  if (!groups.length) {
    return (
      <p className={styles.status}>
        Nothing is listed here yet. Browse the guides by{" "}
        <Link href="/topics" className="font-semibold text-link underline underline-offset-4">topic</Link> instead.
      </p>
    );
  }
  return <GroupCards groups={groups} />;
}
