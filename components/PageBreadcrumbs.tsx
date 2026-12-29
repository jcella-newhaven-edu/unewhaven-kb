"use client";

import { Breadcrumbs, IconChevronRight, Link } from "@heroui/react";

/** The breadcrumb landmark's name on every page. Matches HeroUI's own label for the list. */
export const BREADCRUMBS_LABEL = "Breadcrumbs";

/** A crumb: a page above this one, with its address, or this page itself, last and without one. */
export type Crumb = { label: string; href?: string };

// On phones and touch screens the links are 44px tall, like the site's other links there. The
// negative margins keep a single row where it was; a wrapped row moves down to make room.
const touchTargets = "touch:-my-3 touch:[&_a]:inline-flex touch:[&_a]:min-h-11 touch:[&_a]:items-center";

/**
 * HeroUI's breadcrumbs in a navigation landmark: the trail from Home to this page, the same on
 * every page and at every width. The last crumb is the current page (aria-current="page"), as
 * HeroUI marks it.
 *
 * HeroUI puts each separator after its crumb, so a trail that wraps ends its first line with a
 * chevron pointing at nothing. Here each separator comes before its crumb instead, inside the same
 * item, so it moves to the next line with it. Long titles wrap inside their crumb.
 */
export default function PageBreadcrumbs({ items, className = "" }: { items: readonly Crumb[]; className?: string }) {
  return (
    <nav aria-label={BREADCRUMBS_LABEL} className={className}>
      <Breadcrumbs className={`flex-wrap gap-x-1.5 gap-y-1 ${touchTargets}`}>
        {items.map(({ label, href }, index) => (
          <Breadcrumbs.Item key={`${index}:${href ?? label}`} className="min-w-0 shrink gap-1.5 wrap-anywhere">
            {() => (
              <>
                {index > 0 && <IconChevronRight aria-hidden="true" data-slot="breadcrumbs-separator" className="breadcrumbs__separator flex-none" />}
                <Link href={href} className="breadcrumbs__link min-w-0">{label}</Link>
              </>
            )}
          </Breadcrumbs.Item>
        ))}
      </Breadcrumbs>
    </nav>
  );
}
