import PageBreadcrumbs from "@/components/PageBreadcrumbs";
import { topicHref } from "@/lib/browse-links";

type Crumb = { slug: string; title: string };

/** Home › Topics, then the chosen topic and, for a subtopic, its parent topic first. The last item is the current page. */
export default function TopicsBreadcrumbs({ trail = [] }: { trail?: Crumb[] }) {
  const current = trail.at(-1);
  return (
    <PageBreadcrumbs
      items={[
        { label: "Home", href: "/" },
        current ? { label: "Topics", href: topicHref() } : { label: "Topics" },
        ...trail.slice(0, -1).map((t) => ({ label: t.title, href: topicHref(t.slug) })),
        ...(current ? [{ label: current.title }] : []),
      ]}
    />
  );
}
