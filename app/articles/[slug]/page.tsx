import type { Metadata, ResolvingMetadata } from "next";
import { Suspense } from "react";
import { notFound, permanentRedirect } from "next/navigation";
import { connection } from "next/server";
import { getArticle, getRelatedGuides, readingMinutes } from "@/lib/data/articles";
import { getTopicTrail } from "@/lib/data/topics";
import { siteDate } from "@/lib/date-format";
import { prepareArticleBody } from "@/components/ArticleBody";
import { ArticleHeader, ArticleText, MobileOutline, OutlineHelpLink, OutlineLinks } from "@/components/ArticlePresentation";
import ArticleBreadcrumb from "@/components/ArticleBreadcrumb";
import ArticleFeedback from "@/components/ArticleFeedback";
import ArticleViewBeacon from "@/components/ArticleViewBeacon";
import JsonLd from "@/components/JsonLd";
import NeedMoreHelp from "@/components/NeedMoreHelp";
import PrintButton from "@/components/PrintButton";
import RelatedGuides from "@/components/RelatedGuides";
import TopicSidebar from "@/components/TopicSidebar";
import { guideHref } from "@/lib/browse-links";
import { pagePreview } from "@/lib/link-previews";
import { siteUrl } from "@/lib/site-links";
import { articleStructuredData, publishedDate } from "@/lib/structured-data";

// The Help Desk panel's heading, which both outlines link to.
const HELP_HEADING_ID = "need-more-help-heading";

// Articles render at request time, so the build needs no database and a restart can't
// bring back a page that was unpublished. proxy.ts handles old slugs and unknown articles first.
// A shared link previews as an article, with its summary and the site's share image, and names the
// current URL slug as canonical.
export async function generateMetadata({ params }: PageProps<"/articles/[slug]">, parent: ResolvingMetadata): Promise<Metadata> {
  await connection();
  const { slug } = await params;
  const article = await getArticle(slug);
  if (article && article.slug !== slug) permanentRedirect(`/articles/${encodeURIComponent(article.slug)}`);
  if (!article) return {};
  const published = publishedDate(article);
  return {
    title: article.title,
    description: article.summary,
    ...await pagePreview(parent, {
      type: "article",
      url: guideHref(article.slug),
      title: article.title,
      ...(article.summary && { description: article.summary }),
      modifiedTime: article.updated.toISOString(),
      ...(published && { publishedTime: published.toISOString() }),
    }),
  };
}

// Inside Suspense so the page shell stays static. These checks are a fallback for proxy.ts:
// once streaming starts they give a client-side redirect or a not-found page with noindex.
async function ArticleContent({ params }: Pick<PageProps<"/articles/[slug]">, "params">) {
  await connection();
  const { slug } = await params;
  const article = await getArticle(slug);
  if (!article) notFound();
  if (article.slug !== slug) permanentRedirect(`/articles/${encodeURIComponent(article.slug)}`);

  const [trail, relatedGuides] = await Promise.all([getTopicTrail(article.topicSlug), getRelatedGuides(article.slug)]);
  const { content, headings } = prepareArticleBody(article.body);
  const hasOutline = headings.length > 0;
  const updated = siteDate.format(article.updated);

  return (
    <>
      <JsonLd data={articleStructuredData(article, trail)} />
      <ArticleBreadcrumb trail={trail} />

      <div
        className="grid grid-cols-[var(--article-sidebar-width,0px)_minmax(0,1fr)_var(--article-outline-width,0px)] items-start print:block [grid-template-areas:'topics_article_outline'] min-[791px]:has-[[data-article-sidebar]]:[--article-sidebar-width:13.1875rem] min-[1071px]:has-[[data-article-sidebar]]:[--article-sidebar-width:15.4375rem] min-[1071px]:has-[[data-article-outline]]:[--article-outline-width:12.625rem]"
      >
        <article className="min-w-0 max-w-[49rem] pb-[2.375rem] wrap-anywhere [grid-area:article] min-[791px]:pe-3 print:max-w-none print:p-0">
          <ArticleHeader title={article.title} summary={article.summary} audience={article.audience}>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <p className="flex flex-wrap gap-[0.45rem] text-xs text-kb-muted">
                <span>Updated <time dateTime={article.updated.toISOString()}>{updated}</time></span>
                <span aria-hidden="true">·</span>
                <span>{readingMinutes(article.bodyText)} min read</span>
              </p>
              <PrintButton />
            </div>
          </ArticleHeader>
          {hasOutline && <MobileOutline headings={headings} helpTargetId={HELP_HEADING_ID} className="mt-[1.125rem] min-[1071px]:hidden" />}
          <ArticleText body={content} />
          {/* After the body and before the feedback card, so the Help Desk panel stays last. */}
          {/* Related guides and feedback are for the screen; a printed guide keeps the Help Desk panel. */}
          <RelatedGuides guides={relatedGuides} className="mt-10 print:hidden" />
          <ArticleFeedback key={article.slug} slug={article.slug} className="mt-10 print:hidden" />
          {/* A guide for students lists Student Technical Support first, one for faculty and staff the Help Desk. */}
          <NeedMoreHelp headingId={HELP_HEADING_ID} audience={article.audience} className="mt-6" />
          {/* Only on paper: where the guide is online and how current it is. The production
              address, like the sitemap's, since that's the one to share. */}
          <p className="mt-6 hidden border-t border-kb-line pt-3 text-xs wrap-anywhere text-kb-muted print:block">
            {siteUrl(`/articles/${encodeURIComponent(article.slug)}`)} · Updated {updated}
          </p>
          {/* Counts an anonymous view from the browser once the page is shown; renders nothing. */}
          <ArticleViewBeacon key={article.slug} slug={article.slug} />
        </article>

        <TopicSidebar rootSlug={trail[0]?.slug} currentSlug={slug} />
        {hasOutline && (
          <aside
            data-article-outline=""
            className="sticky top-[calc(var(--kb-header-height)+1.625rem)] ms-9 hidden max-h-[calc(100dvh-var(--kb-header-height)-3.25rem)] overflow-y-auto border-s border-kb-line pt-[0.3125rem] pb-[0.8125rem] ps-3.5 scrollbar-thin [grid-area:outline] min-[1071px]:block print:hidden"
          >
            <nav aria-labelledby="article-outline">
              <h2 id="article-outline" className="mb-2 text-sm leading-[1.4] font-[720] text-kb-heading">On this page</h2>
              <OutlineLinks headings={headings} />
              <OutlineHelpLink targetId={HELP_HEADING_ID} className="mt-2 block border-t border-kb-line pt-2.5" />
            </nav>
          </aside>
        )}
      </div>
    </>
  );
}

export default function ArticlePage({ params }: PageProps<"/articles/[slug]">) {
  return (
    <main className="kb-shell flex-1 pt-[1.625rem] pb-[4.25rem] max-[791px]:pt-[1.125rem]">
      <Suspense fallback={<p className="text-kb-muted">Loading article…</p>}>
        <ArticleContent params={params} />
      </Suspense>
    </main>
  );
}
