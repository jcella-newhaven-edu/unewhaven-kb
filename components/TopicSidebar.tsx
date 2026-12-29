import { Accordion } from "@heroui/react";
import Link from "next/link";
import { getAllArticles, type ArticleSummary } from "@/lib/data/articles";
import { getAllTopics } from "@/lib/data/topics";
import { browseStyles, sidebarLink } from "@/app/browse-styles";

const topicLinks = "my-0 grid list-none gap-0.5 border-s border-kb-line ps-1.5";
// The Topics page's side-column choices (sidebarLink), with the focus outline inside the link, so
// the sidebar's scrolling column can't cut it off. Articles and "View topic" are grey until current.
const topicLink = `${sidebarLink({ inset: true, compact: true })} wrap-anywhere`;
const mutedTopicLink = `${sidebarLink({ muted: true, inset: true, compact: true })} wrap-anywhere`;

export default async function TopicSidebar({
  rootSlug,
  currentSlug,
}: {
  rootSlug?: string;
  currentSlug: string;
}) {
  const [topics, articles] = await Promise.all([getAllTopics(), getAllArticles()]);
  const topicSlugs = new Set(topics.map((topic) => topic.slug));
  const roots = topics.filter((topic) => !topic.parentSlug || !topicSlugs.has(topic.parentSlug));
  if (!roots.length) return null;

  const byTopic = new Map<string, ArticleSummary[]>();
  for (const article of articles) {
    for (const slug of article.topicSlugs) {
      const group = byTopic.get(slug) ?? [];
      group.push(article);
      byTopic.set(slug, group);
    }
  }

  // A plain box around the named "Topics" navigation, not an <aside>, which would add a second,
  // unnamed landmark around it.
  return (
    <div
      data-article-sidebar=""
      className="kb-rail me-7 hidden border-e border-kb-line pe-4 pb-5 [grid-area:topics] tablet:block wide:me-9 print:hidden"
    >
      <nav aria-labelledby="article-topics">
        <h2 id="article-topics" className={browseStyles.sidebarHeading}>Topics</h2>
        <Accordion
          hideSeparator
          defaultExpandedKeys={rootSlug ? [rootSlug] : []}
          className="gap-0"
        >
          {roots.map((topic) => {
            const subtopics = topics.filter((child) => child.parentSlug === topic.slug);
            return (
              <Accordion.Item key={topic.slug} id={topic.slug}>
                <Accordion.Heading>
                  <Accordion.Trigger
                    className="group/topic flex min-h-9 items-center justify-start gap-1.5 rounded-md p-2 text-start text-sm leading-snug font-bold text-kb-heading hover:bg-kb-hover touch:min-h-11"
                  >
                    <Accordion.Indicator className="m-0 size-4 flex-none -rotate-90 text-inherit group-aria-expanded/topic:rotate-0" />
                    {topic.title}
                  </Accordion.Trigger>
                </Accordion.Heading>
                <Accordion.Panel>
                  <Accordion.Body className="pt-0 pe-0 pb-[0.15rem] ps-[0.8125rem]">
                    <ul className={topicLinks}>
                      <li>
                        <Link href={`/topics/${encodeURIComponent(topic.slug)}`} className={mutedTopicLink} prefetch={false}>
                          View topic
                        </Link>
                      </li>
                      <ArticleLinks articles={byTopic.get(topic.slug)} currentSlug={currentSlug} />
                      {subtopics.map((subtopic) => (
                        <li key={subtopic.slug}>
                          <Link
                            href={`/topics/${encodeURIComponent(subtopic.slug)}`}
                            className={topicLink}
                            prefetch={false}
                          >
                            {subtopic.title}
                          </Link>
                          <ul className={topicLinks}>
                            <ArticleLinks articles={byTopic.get(subtopic.slug)} currentSlug={currentSlug} />
                          </ul>
                        </li>
                      ))}
                    </ul>
                  </Accordion.Body>
                </Accordion.Panel>
              </Accordion.Item>
            );
          })}
        </Accordion>
      </nav>
    </div>
  );
}

function ArticleLinks({ articles, currentSlug }: { articles?: ArticleSummary[]; currentSlug: string }) {
  return articles?.map((article) => (
    <li key={article.slug}>
      <Link
        href={`/articles/${encodeURIComponent(article.slug)}`}
        aria-current={article.slug === currentSlug ? "page" : undefined}
        className={mutedTopicLink}
        prefetch={false}
      >
        {article.title}
      </Link>
    </li>
  ));
}
