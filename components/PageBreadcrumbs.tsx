"use client";

import { Breadcrumbs, IconChevronRight, Link } from "@heroui/react";

/** The breadcrumb landmark's name on every page. Matches HeroUI's own label for the list. */
export const BREADCRUMBS_LABEL = "Breadcrumbs";

/** A crumb: a page above this one, with its address, or this page itself, last and without one. */
export type Crumb = { label: string; href?: string };

// On phones and touch screens every crumb, the current page's too, has 12px above and below its
// text, so a one-line link is 44px tall to tap, like the site's other links there, and every row
// of the trail has the same room around its text however it wraps. The negative margins take that
// room back at the top and bottom of the trail, so its first line and the gap under its last stay
// where they are on a wider screen.
const touchTrail = "touch:-my-3";
const touchCrumb = "touch:py-3";

/**
 * HeroUI's breadcrumbs in a navigation landmark: the trail from Home to this page, the same on
 * every page and at every width. The last crumb is the current page (aria-current="page"), as
 * HeroUI marks it.
 *
 * Each separator comes after its crumb, inside the same item, as HeroUI draws it, so a trail that
 * wraps moves whole crumbs to the next line and every line starts with a crumb's name; a line may
 * end with a chevron, which reads as "continues". The current page, last, has none. A crumb only
 * wraps inside itself when it's too long for a line of its own; the current page's stops at two
 * lines, since the page's own heading under it shows the rest.
 */
export default function PageBreadcrumbs({ items, className = "" }: { items: readonly Crumb[]; className?: string }) {
  return (
    <nav aria-label={BREADCRUMBS_LABEL} className={className}>
      <Breadcrumbs className={`flex-wrap gap-x-1.5 gap-y-1 touch:gap-y-0 ${touchTrail}`}>
        {items.map(({ label, href }, index) => (
          <Breadcrumbs.Item key={`${index}:${href ?? label}`} className="min-w-0 shrink gap-1.5 wrap-anywhere">
            {() => (
              <>
                <Link href={href} className={`breadcrumbs__link min-w-0 ${touchCrumb}`}>
                  {href ? label : <span className="line-clamp-2">{label}</span>}
                </Link>
                {index < items.length - 1 && <IconChevronRight aria-hidden="true" data-slot="breadcrumbs-separator" className="breadcrumbs__separator flex-none" />}
              </>
            )}
          </Breadcrumbs.Item>
        ))}
      </Breadcrumbs>
    </nav>
  );
}
