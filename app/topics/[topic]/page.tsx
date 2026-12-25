import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ChevronRightIcon } from "@heroicons/react/24/outline";
import { Breadcrumbs } from "@heroui/react";
import PageBreadcrumbs from "@/components/PageBreadcrumbs";
import TopicIcon from "@/components/TopicIcon";
import { withLastWord } from "@/components/text-wrap";
import { getArticlesByTopics } from "@/lib/data/articles";
import { getSubtopics, getTopicTrail } from "@/lib/data/topics";
import ArticleList from "../../article-list";
import { browseFocus, browseStyles as styles } from "../../browse-styles";

// Topics render at request time, so the build needs no database. proxy.ts sends a 404 for unknown topics.
export async function generateMetadata({ params }: PageProps<"/topics/[topic]">): Promise<Metadata> {
  await connection();
  const { topic: slug } = await params;
  const trail = await getTopicTrail(slug);
  const topic = trail.at(-1);
  return topic ? { title: topic.title, description: topic.description || undefined } : {};
}

// Inside <Suspense> so the page shell stays static while the topic loads.
async function TopicContent({ params }: Pick<PageProps<"/topics/[topic]">, "params">) {
  await connection();
  const { topic: slug } = await params;
  const trail = await getTopicTrail(slug); // [topic] or [parent, subtopic]
  const topic = trail.at(-1);
  if (!topic) notFound();

  // A subtopic can't have subtopics, so only top-level topics look them up.
  const subtopics = topic.parentSlug === null ? await getSubtopics(topic.slug) : [];
  const articles = await getArticlesByTopics([topic.slug, ...subtopics.map((s) => s.slug)]);
  const articlesIn = (s: string) => articles.filter((a) => a.topicSlugs.includes(s));
  const ownArticles = articlesIn(topic.slug);

  return (
    <>
      <PageBreadcrumbs className="flex-wrap">
        <Breadcrumbs.Item href="/">Home</Breadcrumbs.Item>
        <Breadcrumbs.Item href="/topics">Topics</Breadcrumbs.Item>
        {trail.slice(0, -1).map((t) => (
          <Breadcrumbs.Item key={t.slug} href={`/topics/${encodeURIComponent(t.slug)}`}>
            {t.title}
          </Breadcrumbs.Item>
        ))}
        <Breadcrumbs.Item>{topic.title}</Breadcrumbs.Item>
      </PageBreadcrumbs>

      {/* The icon stays beside the title on phones, so the first article shows on the first screen. */}
      <header className="mt-5 flex items-start gap-3 rounded-2xl border border-kb-line bg-linear-to-br from-kb-panel to-background p-4 sm:gap-5 sm:rounded-3xl sm:p-8">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-kb-highlight text-link sm:size-14 sm:rounded-2xl">
          <TopicIcon icon={topic.icon} className="size-5 sm:size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[clamp(1.625rem,4vw,2.75rem)] leading-[1.1] font-[750] tracking-[-0.045em] text-kb-heading wrap-anywhere">
            {topic.title}
          </h1>
          {topic.description && (
            <p className="mt-1.5 max-w-2xl text-[0.9375rem] leading-relaxed text-kb-muted wrap-anywhere sm:mt-2 sm:text-base">{topic.description}</p>
          )}
          <p className="mt-1.5 text-sm text-kb-muted sm:mt-2">
            {articles.length} {articles.length === 1 ? "article" : "articles"}
          </p>
        </div>
      </header>

      <div className="mt-8 flex flex-col gap-8 sm:mt-10 sm:gap-10">
        {ownArticles.length > 0 && (
          <section aria-labelledby="topic-articles-heading">
            <h2 id="topic-articles-heading" className="mb-4 text-xl font-bold tracking-tight text-kb-heading">
              Articles
            </h2>
            <ArticleList articles={ownArticles} heading="h3" />
          </section>
        )}

        {articles.length === 0 && subtopics.length === 0 && <EmptyArticles />}

        {subtopics.map((subtopic) => {
          const list = articlesIn(subtopic.slug);
          const headingId = `subtopic-${subtopic.slug}`;

          return (
            <section key={subtopic.slug} aria-labelledby={headingId} className="border-t border-kb-line pt-6">
              <div className="mb-4 flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-kb-highlight text-link">
                  <TopicIcon icon={subtopic.icon} className="size-5" />
                </span>
                <div className="min-w-0">
                  <h2 id={headingId} className="text-xl font-bold tracking-tight text-kb-heading wrap-anywhere">
                    {/* Inline, with the chevron kept with the last word, so it always sits right after
                        the title instead of jumping to the far edge when the title wraps. */}
                    <Link
                      href={`/topics/${encodeURIComponent(subtopic.slug)}`}
                      className={`group rounded-sm hover:underline hover:underline-offset-4 ${browseFocus}`}
                    >
                      {withLastWord(
                        subtopic.title,
                        <ChevronRightIcon aria-hidden="true" className="ms-1.5 inline size-4 align-[-0.0625em] text-kb-muted group-hover:text-link rtl:rotate-180" />,
                      )}
                    </Link>
                  </h2>
                  {subtopic.description && <p className="mt-1 max-w-2xl text-sm leading-relaxed text-kb-muted wrap-anywhere">{subtopic.description}</p>}
                </div>
              </div>
              {list.length > 0 ? <ArticleList articles={list} heading="h3" /> : <EmptyArticles />}
            </section>
          );
        })}
      </div>
    </>
  );
}

function EmptyArticles() {
  return (
    <p className="rounded-2xl border border-dashed border-kb-line px-4 py-5 text-sm text-kb-muted">
      No articles yet.
    </p>
  );
}

export default function TopicPage({ params }: PageProps<"/topics/[topic]">) {
  return (
    <main className={styles.shell}>
      <Suspense fallback={<p className={styles.status}>Loading topic…</p>}>
        <TopicContent params={params} />
      </Suspense>
    </main>
  );
}
