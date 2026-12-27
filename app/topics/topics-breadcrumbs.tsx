import { Breadcrumbs } from "@heroui/react";
import PageBreadcrumbs from "@/components/PageBreadcrumbs";
import { topicHref } from "@/lib/browse-links";

type Crumb = { slug: string; title: string };

/** Home › Topics, then the chosen topic and, for a subtopic, its parent topic first. The last item is the current page. */
export default function TopicsBreadcrumbs({ trail = [] }: { trail?: Crumb[] }) {
  const current = trail.at(-1);
  return (
    <PageBreadcrumbs className="flex-wrap">
      <Breadcrumbs.Item href="/">Home</Breadcrumbs.Item>
      {current ? <Breadcrumbs.Item href={topicHref()}>Topics</Breadcrumbs.Item> : <Breadcrumbs.Item>Topics</Breadcrumbs.Item>}
      {trail.slice(0, -1).map((t) => (
        <Breadcrumbs.Item key={t.slug} href={topicHref(t.slug)}>{t.title}</Breadcrumbs.Item>
      ))}
      {current && <Breadcrumbs.Item>{current.title}</Breadcrumbs.Item>}
    </PageBreadcrumbs>
  );
}
