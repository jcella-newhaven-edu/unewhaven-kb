import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { Breadcrumbs, Button } from "@heroui/react";
import PageBreadcrumbs from "@/components/PageBreadcrumbs";
import { audienceFilterPhrase, matchesAudienceFilter, parseAudienceFilter, type AudienceFilter } from "@/lib/article-audience";
import { guideCount } from "@/lib/browse-links";
import { getAllArticles } from "@/lib/data/articles";
import AudienceSelect from "../audience-filter";
import { browseFocus, browseStyles as styles } from "../browse-styles";
import { groupByLetter } from "./a-to-z";
import AToZIndex from "./a-to-z-index";

// Old links to /articles?topic=<slug>, from when this page listed guides by topic, are sent on to
// /topics/<slug> by proxy.ts, so this page never reads ?topic=. It reads ?audience=, the Audience
// filter, which the proxy never sees.
export const metadata: Metadata = { title: "All guides" };

const filterLink = `rounded-sm font-[650] text-link underline underline-offset-4 ${browseFocus}`;

export default function AllGuidesPage({ searchParams }: PageProps<"/articles">) {
  return (
    <main className={styles.shell}>
      <PageBreadcrumbs>
        <Breadcrumbs.Item href="/">Home</Breadcrumbs.Item>
        <Breadcrumbs.Item>All guides</Breadcrumbs.Item>
      </PageBreadcrumbs>

      <h1 className={styles.heading}>All guides</h1>
      <p className={styles.intro}>Every published guide, A to Z.</p>

      <Suspense fallback={<AudienceForm audience="all" />}>
        <ChosenAudienceForm searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={<p className={styles.status}>Loading guides…</p>}>
        <EveryGuide searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

/**
 * The Audience filter as a plain GET form, so it needs no script of its own and the narrowed page
 * has an address to share. Every guide stays public: the filter only hides the guides written for
 * the other group.
 */
function AudienceForm({ audience }: { audience: AudienceFilter }) {
  return (
    <form method="get" action="/articles" aria-label="Filter guides" className="mt-5 flex flex-wrap items-center gap-2.5">
      <AudienceSelect id="guides-audience" value={audience} />
      <Button
        type="submit"
        variant="secondary"
        className={`h-auto min-h-11 rounded-[0.625rem] border border-kb-line bg-kb-panel font-[650] text-kb-heading data-[hovered]:bg-kb-hover ${browseFocus}`}
      >
        Show guides
      </Button>
    </form>
  );
}

async function chosenAudience(searchParams: PageProps<"/articles">["searchParams"]) {
  return parseAudienceFilter((await searchParams).audience);
}

async function ChosenAudienceForm({ searchParams }: Pick<PageProps<"/articles">, "searchParams">) {
  return <AudienceForm audience={await chosenAudience(searchParams)} />;
}

// Rendered at request time, so the list never comes from the build. The filter narrows the cached
// list in memory, so every filter shares one cache entry.
async function EveryGuide({ searchParams }: Pick<PageProps<"/articles">, "searchParams">) {
  await connection();
  const [audience, articles] = await Promise.all([chosenAudience(searchParams), getAllArticles()]);
  const shown = articles.filter((article) => matchesAudienceFilter(article.audience, audience));
  const phrase = audienceFilterPhrase(audience);
  return (
    <>
      {phrase && articles.length > 0 && (
        <p className={styles.status}>
          {guideCount(shown.length)} {phrase}, including guides for everyone.{" "}
          <Link href="/articles" className={filterLink}>Show all guides</Link>
        </p>
      )}
      <AToZIndex groups={groupByLetter(shown)} filtered={audience !== "all" && articles.length > 0} />
    </>
  );
}
