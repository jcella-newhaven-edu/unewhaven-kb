import type { ReactNode } from "react";
import { Chip, Disclosure } from "@heroui/react";
import { AdjustmentsHorizontalIcon } from "@heroicons/react/20/solid";
import { guideCount } from "@/lib/browse-links";
import { browseStyles } from "./browse-styles";

/**
 * The Topics page's and Search's layout: a side column beside the page's list from the tablet width
 * (49.375rem, where an article's Topics column appears too), sticky under the header and scrolling
 * on its own (kb-rail); narrower, the same choices in a picker above the list (SidebarPicker), so
 * they are never stranded below the whole list.
 *
 * rail is the column's content, a landmark with its own heading; picker is a SidebarPicker. The
 * column keeps room inside its scrolling box (ps-1, offset by -ms-1) for its choices' focus outline.
 */
export default function BrowseSidebarLayout({
  rail,
  picker,
  children,
  className = "",
}: {
  rail: ReactNode;
  picker: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`grid items-start gap-x-7 tablet:grid-cols-[13rem_minmax(0,1fr)] wide:grid-cols-[15.5rem_minmax(0,1fr)] wide:gap-x-10 ${className}`}>
      <div className="kb-rail -ms-1 border-e border-kb-line ps-1 pe-3 pb-4 max-tablet:hidden">{rail}</div>
      <div className="min-w-0">
        {picker}
        {children}
      </div>
    </div>
  );
}

/**
 * The side column's choices on phones and narrow tablets: HeroUI's Disclosure, closed until opened,
 * so the list starts near the top of the screen. trigger is the button's content, saying what is
 * chosen; the Disclosure's root is group/picker, so it can show "Change" or "Close" by
 * group-data-[expanded=true]/picker. headingLevel puts the button in a heading of that level.
 * On Topics each choice is another topic's page, so the picker is closed again after one; on Search
 * a choice keeps the page and only changes its address, so Filters stays open for the next one.
 *
 * className places it and says from which width it's hidden: by default under the layout's list,
 * hidden from the tablet width, where the side column shows. The Articles page's phone Filters
 * pass their own (hidden from the table width). bodyClassName lays out the choices inside.
 */
export function SidebarPicker({
  trigger,
  headingLevel,
  className = "mb-6 tablet:hidden",
  bodyClassName = "p-2",
  children,
}: {
  trigger: ReactNode;
  headingLevel?: 2 | 3;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
}) {
  const button = (
    <Disclosure.Trigger className="flex min-h-13 w-full items-center gap-3 rounded-xl px-3.75 py-2 text-start group-data-[expanded=true]/picker:rounded-b-none hover:bg-kb-hover">
      {trigger}
      <Disclosure.Indicator aria-hidden="true" className="text-kb-muted" />
    </Disclosure.Trigger>
  );
  return (
    <Disclosure className={`group/picker rounded-xl border border-kb-line bg-background data-[expanded=true]:bg-kb-panel/40 ${className}`}>
      {headingLevel ? <Disclosure.Heading level={headingLevel}>{button}</Disclosure.Heading> : button}
      <Disclosure.Content>
        <Disclosure.Body className={`border-t border-kb-line ${bodyClassName}`}>{children}</Disclosure.Body>
      </Disclosure.Content>
    </Disclosure>
  );
}

/**
 * A Filters picker's button content (Search's and the Articles page's): the word Filters, an
 * "N active" chip when any filter is on, and a line saying which. The spaces and the hidden comma
 * and full stop between the parts are for the button's name; the layout drops them on screen.
 */
export function FiltersSummary({ activeCount, summary }: { activeCount: number; summary: string }) {
  return (
    <>
      <AdjustmentsHorizontalIcon aria-hidden="true" className="size-5 flex-none text-link" />
      <span className="grid min-w-0 flex-1">
        <span className="flex items-center gap-2 text-md leading-snug font-bold text-kb-heading">
          Filters
          {activeCount > 0 && (
            <>
              <span className="sr-only">,</span>{" "}
              <Chip size="sm" className="rounded-full bg-kb-highlight px-2 text-xs font-bold text-kb-heading">{`${activeCount} active`}</Chip>
            </>
          )}
        </span>
        <span className="sr-only">.</span>{" "}
        <span className="text-sm leading-snug text-kb-muted wrap-anywhere">{summary}</span>
      </span>
    </>
  );
}

/**
 * A guide count shown as a bare number, by default at the end of a side column choice; screen
 * readers hear "17 guides" instead, after `prefix`.
 */
export function GuideCount({ n, className = browseStyles.sidebarCount, prefix = "" }: { n: number; className?: string; prefix?: string }) {
  return (
    <span className={className}>
      <span aria-hidden="true">{n}</span>
      <span className="sr-only">{prefix}{guideCount(n)}</span>
    </span>
  );
}
