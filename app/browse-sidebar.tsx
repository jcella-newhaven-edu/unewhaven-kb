import type { ReactNode } from "react";
import { Disclosure } from "@heroui/react";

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
 * Each choice is a new page, so the picker is closed again after one.
 */
export function SidebarPicker({
  trigger,
  headingLevel,
  children,
}: {
  trigger: ReactNode;
  headingLevel?: 2 | 3;
  children: ReactNode;
}) {
  const button = (
    <Disclosure.Trigger className="flex min-h-13 w-full items-center gap-3 rounded-xl px-3.75 py-2 text-start group-data-[expanded=true]/picker:rounded-b-none hover:bg-kb-hover">
      {trigger}
      <Disclosure.Indicator aria-hidden="true" className="text-kb-muted" />
    </Disclosure.Trigger>
  );
  return (
    <Disclosure className="group/picker mb-6 rounded-xl border border-kb-line bg-background data-[expanded=true]:bg-kb-panel/40 tablet:hidden">
      {headingLevel ? <Disclosure.Heading level={headingLevel}>{button}</Disclosure.Heading> : button}
      <Disclosure.Content>
        <Disclosure.Body className="border-t border-kb-line p-2">{children}</Disclosure.Body>
      </Disclosure.Content>
    </Disclosure>
  );
}
