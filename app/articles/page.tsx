import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { Button } from "@heroui/react";
import PageBreadcrumbs from "@/components/PageBreadcrumbs";
import { audienceFilterPhrase, matchesAudienceFilter, parseAudienceFilter, type AudienceFilter } from "@/lib/article-audience";
import { guideCount } from "@/lib/browse-links";
import { getAllArticles } from "@/lib/data/articles";
import AudienceSelect from "../audience-filter";
import { browseStyles as styles } from "../browse-styles";
import { groupByLetter } from "./a-to-z";
import AToZIndex from "./a-to-z-index";

// The page reads only ?audience=, the Audience filter, and ignores any other query. proxy.ts never
// runs here, so the page never waits for its slug lookup.
export const metadata: Metadata = { title: "All guides" };

// 44 pixels tall on phones and touch screens, where it is a target of its own at the end of its line.
const filterLink = `rounded-sm font-bold text-link underline underline-offset-4 touch:inline-flex touch:min-h-11 touch:items-center kb-focus`;

export default function AllGuidesPage({ searchParams }: PageProps<"/articles">) {
  return (
    <main className={styles.shell}>
      <PageBreadcrumbs items={[{ label: "Home", href: "/" }, { label: "All guides" }]} />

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
 * The Audience filter as a plain GET form, so the narrowed page has an address to share. The list
 * it narrows streams in, so like every public page's content it shows only with JavaScript on
 * (components/NoScriptNotice.tsx). Every guide stays public: the filter only hides the guides
 * written for the other group.
 */
function AudienceForm({ audience }: { audience: AudienceFilter }) {
  return (
    <form method="get" action="/articles" aria-label="Filter guides" className="mt-5 flex flex-wrap items-center gap-2.5">
      <AudienceSelect id="guides-audience" value={audience} />
      {/* HeroUI's large secondary pill, 44px tall like the Audience select beside it. */}
      <Button type="submit" variant="secondary" size="lg" className="h-11">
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
