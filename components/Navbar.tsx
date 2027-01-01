"use client";

import { Suspense, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button, Popover } from "@heroui/react";
import { Bars3Icon, BookOpenIcon } from "@heroicons/react/24/outline";
import { IT_SUPPORT_URL } from "@/lib/site-links";
import { NavbarSearchTrigger } from "./SearchDialog";
import BoldSafeLabel from "./BoldSafeLabel";
import ExternalLinkIcon from "./ExternalLinkIcon";
import ThemeToggle from "./ThemeToggle";

/**
 * The site's main links, in the order both the desktop nav and the phone menu show them. within
 * lists the paths of pages inside a section: articles are filed under topics, and their
 * breadcrumb leads back to their topic, so an article page marks Topics, not All guides.
 * Getting started isn't here: the footer links to it, and so does the top of the Topics page
 * ("New here? Getting started"), so the header keeps to the ways of finding any guide. Its pages
 * mark nothing in the header.
 */
export const NAV_ITEMS = [
  { label: "Topics", href: "/topics", within: ["/topics/", "/articles/"] },
  { label: "All guides", href: "/articles" },
  { label: "Help Desk", href: IT_SUPPORT_URL, external: true },
] as const satisfies readonly { label: string; href: string; external?: true; within?: readonly string[] }[];

type NavItem = (typeof NAV_ITEMS)[number];

type NavCurrent = "page" | "true" | undefined;

/** "page" on the section's own page, "true" on a page inside it, such as a topic or an article. */
export function navCurrent(item: NavItem, pathname: string | null): NavCurrent {
  if (!pathname || "external" in item) return undefined;
  if (pathname === item.href) return "page";
  return "within" in item && item.within.some((prefix) => pathname.startsWith(prefix)) ? "true" : undefined;
}

// The current section is marked by a shaded background and bold text only, like the site's other
// selected items, never by an underline; hovering underlines only the other links. Each label
// keeps its bold width (BoldSafeLabel), so the links don't shift from one section to the next.
// Desktop links are 44px tall on touch screens (a tablet, or a phone held sideways).
const currentSection = "aria-[current]:bg-kb-highlight aria-[current]:font-bold not-aria-[current]:hover:underline";
const desktopLink =
  `inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-sm font-semibold text-kb-heading underline-offset-4 touch:min-h-11 ${currentSection} kb-focus`;
const menuLink =
  `flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-md font-semibold text-kb-heading underline-offset-4 not-aria-[current]:hover:bg-kb-hover ${currentSection} kb-focus-inset`;

function NavLink({ item, pathname, className, onNavigate }: {
  item: NavItem;
  pathname: string | null;
  className: string;
  onNavigate?: () => void;
}) {
  if ("external" in item) {
    return (
      <a href={item.href} className={className} onClick={onNavigate}>
        {item.label} <ExternalLinkIcon />
      </a>
    );
  }
  const current = navCurrent(item, pathname);
  return (
    <Link href={item.href} aria-current={current} className={className} onClick={onNavigate}>
      <BoldSafeLabel>{item.label}</BoldSafeLabel>
    </Link>
  );
}

export default function Navbar() {
  return (
    <Suspense fallback={<NavbarView pathname={null} />}>
      <CurrentNavbar />
    </Suspense>
  );
}

const noSubscribe = () => () => {};

/**
 * The header with the current section marked, from the browser's address. proxy.ts serves a
 * missing article or topic by rewriting it to the not-found page, which the server renders with the
 * rewritten path while usePathname() in the browser reads the address typed: the two would mark
 * different sections and fail to hydrate. So, as Next.js's usePathname docs advise for rewrites
 * ("Avoid hydration mismatch with rewrites"), the server and the hydrating render mark no section,
 * and the current one is marked straight after hydration, from the address.
 */
function CurrentNavbar() {
  const pathname = usePathname();
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);
  return <NavbarView pathname={hydrated ? pathname : null} />;
}

export function NavbarView({ pathname }: { pathname: string | null }) {
  return (
    <header className="sticky top-0 z-(--kb-z-header) grid min-h-(--kb-header-height) items-center border-b border-kb-line bg-background/95 backdrop-blur print:hidden">
      <div className="kb-shell flex items-center justify-between gap-2 sm:gap-5">
        {/* Named by its visible text, plus "home" for screen readers (WCAG 2.5.3). */}
        <Link
          href="/"
          className="flex shrink-0 items-center gap-2 rounded-lg text-kb-heading touch:min-h-11 kb-focus sm:gap-3"
        >
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-unh-primary text-unh-secondary sm:size-10 sm:rounded-xl">
            <BookOpenIcon aria-hidden="true" className="size-4.5 sm:size-5.5" />
          </span>
          <span className="whitespace-nowrap">
            <span className="block text-2xs leading-tight font-semibold text-kb-muted">
              University of New Haven
            </span>{" "}
            <span className="block text-sm leading-tight font-bold tracking-tight sm:text-base">
              Knowledge Base
            </span>
            <span className="sr-only">, home</span>
          </span>
        </Link>

        {/* Phones and touch screens get 44px buttons; the theme switch moves into the menu on phones so
            they fit at 320px. */}
        <div className="flex shrink-0 items-center gap-2">
          <nav aria-label="Main navigation" className="mr-1.5 hidden items-center gap-1 md:flex">
            {NAV_ITEMS.map((item) => (
              <NavLink key={item.href} item={item} pathname={pathname} className={desktopLink} />
            ))}
          </nav>

          <NavbarSearchTrigger />
          <ThemeToggle className="max-sm:hidden" />
          <MobileMenu pathname={pathname} />
        </div>
      </div>
    </header>
  );
}

function MobileMenu({ pathname }: { pathname: string | null }) {
  const [isOpen, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <div className="md:hidden">
      <Popover isOpen={isOpen} onOpenChange={setOpen}>
        <Button
          aria-label="Navigation menu"
          isIconOnly
          variant="secondary"
          size="sm"
          className="size-11 min-w-11 border border-kb-line bg-kb-panel text-kb-heading data-[hovered=true]:bg-kb-hover sm:size-9 sm:min-w-9 touch:size-11 touch:min-w-11"
        >
          <Bars3Icon aria-hidden="true" className="size-5" />
        </Button>
        <Popover.Content placement="bottom end" className="w-60 max-w-[calc(100vw-1.875rem)] rounded-2xl border border-kb-line bg-background">
          <Popover.Dialog aria-label="Navigation menu" className="p-1.5">
            <nav aria-label="Main navigation">
              <ul>
                {NAV_ITEMS.map((item) => (
                  <li key={item.href}>
                    <NavLink item={item} pathname={pathname} className={menuLink} onNavigate={close} />
                  </li>
                ))}
              </ul>
            </nav>
            {/* The label makes the whole row a 44px target for the switch. */}
            <div className="mt-1.5 border-t border-kb-line pt-1.5 sm:hidden">
              <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg px-3 text-md font-semibold text-kb-heading">
                Dark mode
                <ThemeToggle />
              </label>
            </div>
          </Popover.Dialog>
        </Popover.Content>
      </Popover>
    </div>
  );
}
