import Link from "next/link";
import { ChevronLeftIcon, ChevronRightIcon } from "@heroicons/react/20/solid";
import { BREADCRUMBS_LABEL } from "./PageBreadcrumbs";

const crumbLink = "rounded-sm text-link underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

/**
 * The article's place in the topics, without the article itself: the h1 right below already
 * names it. Each separator sits with the crumb after it, so a wrapped crumb takes its separator
 * along. Phones show only a link back to the article's topic.
 */
export default function ArticleBreadcrumb({ trail }: { trail: { slug: string; title: string }[] }) {
  const crumbs = [{ href: "/", title: "Home" }, ...trail.map((topic) => ({
    href: `/topics/${encodeURIComponent(topic.slug)}`,
    title: topic.title,
  }))];
  const parent = crumbs[crumbs.length - 1];
  return (
    <nav aria-label={BREADCRUMBS_LABEL} className="mb-[1.8rem] text-sm leading-5 max-[791px]:-mt-2.5 max-[791px]:mb-3.5 print:hidden">
      <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1 max-[791px]:hidden">
        {crumbs.map(({ href, title }, index) => (
          <li key={href} className="inline-flex min-w-0 items-center gap-1.5 wrap-anywhere">
            {index > 0 && <ChevronRightIcon aria-hidden="true" className="size-3.5 flex-none text-kb-muted rtl:rotate-180" />}
            <Link href={href} className={crumbLink}>{title}</Link>
          </li>
        ))}
      </ol>
      <Link href={parent.href} className={`inline-flex min-h-11 max-w-full items-center gap-1 font-[650] min-[791px]:hidden ${crumbLink}`}>
        <ChevronLeftIcon aria-hidden="true" className="size-4 flex-none rtl:rotate-180" />
        <span className="min-w-0 wrap-anywhere"><span className="sr-only">Back to</span> {parent.title}</span>
      </Link>
    </nav>
  );
}
