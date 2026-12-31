import PageBreadcrumbs from "./PageBreadcrumbs";
import { topicHref } from "@/lib/browse-links";

/**
 * The article's place in the topics: Home, its topic (and that topic's parent first, for a
 * subtopic), then the article itself as the current page, the same HeroUI trail as a topic page's,
 * on phones too. Left out of a printed guide.
 */
export default function ArticleBreadcrumb({ trail, title }: { trail: { slug: string; title: string }[]; title: string }) {
  const items = [
    { label: "Home", href: "/" },
    ...trail.map((topic) => ({ label: topic.title, href: topicHref(topic.slug) })),
    { label: title },
  ];
  return <PageBreadcrumbs items={items} className="mb-6 tablet:mb-7 print:hidden" />;
}
