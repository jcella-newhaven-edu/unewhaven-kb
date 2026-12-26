import { Breadcrumbs } from "@heroui/react";
import PageBreadcrumbs from "@/components/PageBreadcrumbs";
import { allGuidesHref } from "./guides-href";

type Crumb = { slug: string; title: string };

/** Home › All guides, then the chosen topic and, for a subtopic, its parent topic first. The last item is the current page. */
export default function GuidesBreadcrumbs({ trail = [] }: { trail?: Crumb[] }) {
  const current = trail.at(-1);
  return (
    <PageBreadcrumbs className="flex-wrap">
      <Breadcrumbs.Item href="/">Home</Breadcrumbs.Item>
      {/* A crumb that turns from a link into the current page, or back, gets a new key, so it mounts
          afresh: reused, React Aria keeps the focused link's focus ring on the plain text. */}
      {current
        ? <Breadcrumbs.Item key="all-link" href={allGuidesHref()}>All guides</Breadcrumbs.Item>
        : <Breadcrumbs.Item key="all-current">All guides</Breadcrumbs.Item>}
      {trail.slice(0, -1).map((t) => (
        <Breadcrumbs.Item key={t.slug} href={allGuidesHref(t.slug)}>{t.title}</Breadcrumbs.Item>
      ))}
      {current && <Breadcrumbs.Item key={`current-${current.slug}`}>{current.title}</Breadcrumbs.Item>}
    </PageBreadcrumbs>
  );
}

