import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { ChevronRightIcon, SparklesIcon } from "@heroicons/react/24/outline";
import { getAllArticles } from "@/lib/data/articles";
import { getTopics } from "@/lib/data/topics";
import { gettingStartedHref } from "@/lib/getting-started";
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
      <NewHereLink />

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

/**
 * A small link for newcomers, under the intro: the header doesn't link to Getting started, so this
 * and the footer are the ways there. Only on /topics, not on a topic's own page. One link, named
 * "New here? Getting started", 44px tall on phones and touch screens. Its hover shade is
 * --kb-panel, not --kb-hover, which is too dark behind link-coloured text in the light theme.
 */
function NewHereLink() {
  return (
    <p className="mt-4 max-[33.125rem]:mt-3">
      <Link
        href={gettingStartedHref()}
        className={`group inline-flex min-h-9 items-center gap-2 rounded-full border border-kb-line bg-background py-1 ps-1.5 pe-3 text-sm leading-[1.35] text-kb-heading no-underline hover:border-link hover:bg-kb-panel max-[49.375rem]:min-h-11 pointer-coarse:min-h-11 ${browseFocus}`}
      >
        <span aria-hidden="true" className="grid size-6 flex-none place-items-center rounded-full bg-kb-highlight text-link">
          <SparklesIcon className="size-3.5" />
        </span>
        <span>
          <span className="text-kb-muted">New here?</span>{" "}
          <span className="font-[650] text-link underline-offset-4 group-hover:underline">Getting started</span>
        </span>
        <ChevronRightIcon aria-hidden="true" className="size-3.5 flex-none text-link rtl:rotate-180" />
      </Link>
    </p>
  );
}
