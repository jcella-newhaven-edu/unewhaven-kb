import type { Metadata, ResolvingMetadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Breadcrumbs } from "@heroui/react";
import NeedMoreHelp from "@/components/NeedMoreHelp";
import PageBreadcrumbs from "@/components/PageBreadcrumbs";
import { getGettingStartedPage } from "@/lib/data/getting-started";
import { gettingStartedHref, introParagraphs } from "@/lib/getting-started";
import { pagePreview } from "@/lib/link-previews";
import ArticleList from "../../article-list";
import { browseStyles as styles } from "../../browse-styles";

const descriptionMax = 160;

/** The intro's first paragraph, cut at a word to fit a search result's description. */
function describe(intro: string) {
  const [first] = introParagraphs(intro);
  if (!first || first.length <= descriptionMax) return first;
  return `${first.slice(0, descriptionMax - 1).replace(/\s+\S*$/, "")}…`;
}

// Rendered at request time, so the build needs no database. proxy.ts sends a 404 for unknown pages.
export async function generateMetadata({ params }: PageProps<"/getting-started/[slug]">, parent: ResolvingMetadata): Promise<Metadata> {
  await connection();
  const page = await getGettingStartedPage((await params).slug);
  if (!page) return {};
  const title = `Getting started: ${page.title}`;
  const description = describe(page.intro);
  return {
    title,
    ...(description && { description }),
    ...await pagePreview(parent, { url: gettingStartedHref(page.slug), title, ...(description && { description }) }),
  };
}

/**
 * One group's getting started page: its title, its intro, its guides in the order editors chose,
 * and the Help Desk panel. Only published guides are listed. The guides and the panel use the
 * page's full width; the intro keeps its readable measure, and the guides are cards two to a row
 * on wide screens, so no line of text runs the width of the screen.
 */
export default function GettingStartedGroupPage({ params }: PageProps<"/getting-started/[slug]">) {
  return (
    <main className={styles.shell}>
      <Suspense fallback={<p className={styles.status}>Loading guides…</p>}>
        <Group params={params} />
      </Suspense>
    </main>
  );
}

async function Group({ params }: Pick<PageProps<"/getting-started/[slug]">, "params">) {
  await connection();
  const page = await getGettingStartedPage((await params).slug);
  if (!page) notFound();
  const paragraphs = introParagraphs(page.intro);

  return (
    <>
      <PageBreadcrumbs className="flex-wrap">
        <Breadcrumbs.Item href="/">Home</Breadcrumbs.Item>
        <Breadcrumbs.Item href={gettingStartedHref()}>Getting started</Breadcrumbs.Item>
        <Breadcrumbs.Item>{page.title}</Breadcrumbs.Item>
      </PageBreadcrumbs>

      <h1 className={styles.heading}>{page.title}</h1>
      {paragraphs.map((paragraph, index) => (
        <p key={index} className={`${index ? "mt-2" : "mt-3"} ${styles.introText} wrap-anywhere`}>{paragraph}</p>
      ))}

      <section aria-labelledby="getting-started-guides" className="mt-8 max-[33.125rem]:mt-6">
        <h2 id="getting-started-guides" className="text-xl leading-[1.2] font-[720] tracking-[-0.035em] text-kb-heading">
          Start with these guides
        </h2>
        {page.guides.length ? (
          <ArticleList articles={page.guides} heading="h3" ordered columns className="mt-3" />
        ) : (
          <p className={styles.status}>
            No guides are listed here at the moment. Browse the guides by{" "}
            <Link href="/topics" className="font-semibold text-link underline underline-offset-4">topic</Link> instead.
          </p>
        )}
      </section>

      <NeedMoreHelp className="mt-10 max-[33.125rem]:mt-8" />
    </>
  );
}
