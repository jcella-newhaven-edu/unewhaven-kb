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
 * Every crumb but the current page ends with its chevron, so a trail that wraps moves whole crumbs
 * to the next line and every line starts with a crumb's name; a line may end with a chevron, which
 * reads as "continues". The current page, last, has none.
 *
 * The chevron is the end of the crumb's own run of text, inside its link and hidden from screen
 * readers, held to the last word by a word joiner (kb-join-previous). HeroUI draws it beside the
 * link, where it stood at the far edge of the line, away from the text, when a long crumb wrapped.
 * So a crumb and its chevron are one unit: a crumb only wraps inside itself when the two don't fit
 * on a line of their own, which includes a name up to 18px (the chevron and its gap) short of the
 * line, rather than letting the chevron start the next line; its last word then takes the chevron
 * with it. The current page's crumb stops at two lines, since the page's own heading under it
 * shows the rest.
 */
export default function PageBreadcrumbs({ items, className = "" }: { items: readonly Crumb[]; className?: string }) {
  return (
    <nav aria-label={BREADCRUMBS_LABEL} className={className}>
      <Breadcrumbs className={`flex-wrap gap-x-1.5 gap-y-1 touch:gap-y-0 ${touchTrail}`}>
        {items.map(({ label, href }, index) => (
          <Breadcrumbs.Item key={`${index}:${href ?? label}`} className="min-w-0 shrink wrap-anywhere">
            {() => (
              <Link href={href} className={`breadcrumbs__link min-w-0 ${touchCrumb}`}>
                {index < items.length - 1 ? (
                  // One run of text with the chevron at its end, so the chevron follows the crumb's
                  // last word however the crumb wraps. It's inside the link, hidden from screen readers.
                  <span>
                    {label.trim()}
                    <span aria-hidden="true" className="kb-join-previous">
                      <IconChevronRight aria-hidden="true" data-slot="breadcrumbs-separator" className="breadcrumbs__separator ms-1.5 inline-block align-middle" />
                    </span>
                  </span>
                ) : href ? (
                  label
                ) : (
                  <span className="line-clamp-2">{label}</span>
                )}
              </Link>
            )}
          </Breadcrumbs.Item>
        ))}
      </Breadcrumbs>
    </nav>
  );
}
