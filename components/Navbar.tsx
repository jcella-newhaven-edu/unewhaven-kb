"use client";

import { Suspense, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Button, Popover } from "@heroui/react";
import { ArrowUpRightIcon, Bars3Icon, BookOpenIcon } from "@heroicons/react/24/outline";
import { IT_SUPPORT_URL } from "@/lib/site-links";
import { NavbarSearchTrigger } from "./SearchDialog";
import ThemeToggle from "./ThemeToggle";

/** The site's main links, in the order both the desktop nav and the phone menu show them. */
export const NAV_ITEMS = [
  { label: "Topics", href: "/topics" },
  // ?topic= narrows All guides to one topic; see navCurrent.
  { label: "All guides", href: "/articles", narrowedBy: "topic" },
  { label: "Help Desk", href: IT_SUPPORT_URL, external: true },
] as const satisfies readonly { label: string; href: string; external?: true; narrowedBy?: string }[];

type NavItem = (typeof NAV_ITEMS)[number];

type NavCurrent = "page" | "true" | undefined;

/**
 * "page" on the section's own page, "true" anywhere inside it: an article under /articles, or
 * the page narrowed to a topic, such as /articles?topic=printing. narrowing is the value of the
 * query parameter that narrows the page, so an empty ?topic= or an unrelated query, such as
 * ?utm_source=, still marks the page itself. The header can't tell whether a topic exists, so
 * a mistyped one, which the page answers with the full list, also reads "true".
 */
export function navCurrent(href: string, pathname: string | null, narrowing = ""): NavCurrent {
  if (!pathname || !href.startsWith("/")) return undefined;
  if (pathname === href) return narrowing ? "true" : "page";
  return pathname.startsWith(`${href}/`) ? "true" : undefined;
}

const focusRing = "focus-visible:outline-2 focus-visible:outline-focus";
const desktopLink =
  `inline-flex items-center gap-1 rounded-sm text-sm font-semibold text-kb-heading underline-offset-4 hover:underline focus-visible:outline-offset-4 ${focusRing}`;
const menuLink =
  `flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-[0.9375rem] font-semibold text-kb-heading underline-offset-4 hover:bg-kb-hover hover:underline focus-visible:-outline-offset-2 ${focusRing}`;

function NavLink({ item, pathname, className, onNavigate }: {
  item: NavItem;
  pathname: string | null;
  className: string;
  onNavigate?: () => void;
}) {
  if ("external" in item) {
    return (
      <a href={item.href} className={className} onClick={onNavigate}>
        {item.label} <ArrowUpRightIcon aria-hidden="true" className="size-3.5 flex-none" />
      </a>
    );
  }
  const current = navCurrent(item.href, pathname);
  const link = (value: NavCurrent) => (
    <Link href={item.href} aria-current={value} className={`${className} ${value ? "underline" : ""}`} onClick={onNavigate}>
      {item.label}
    </Link>
  );
  if (current !== "page" || !("narrowedBy" in item)) return link(current);
  // Only the section's own page reads the query, so the rest of the header stays in the static
  // shell. Both values underline the link, so nothing moves when the real one streams in.
  return (
    <Suspense fallback={link(current)}>
      <QueryAwareLink href={item.href} pathname={pathname} param={item.narrowedBy} render={link} />
    </Suspense>
  );
}

function QueryAwareLink({ href, pathname, param, render }: {
  href: string;
  pathname: string | null;
  param: string;
  render: (value: NavCurrent) => ReactNode;
}) {
  return render(navCurrent(href, pathname, useSearchParams().get(param) ?? ""));
}

export default function Navbar() {
  return (
    <Suspense fallback={<NavbarView pathname={null} />}>
      <CurrentNavbar />
    </Suspense>
  );
}

function CurrentNavbar() {
  return <NavbarView pathname={usePathname()} />;
}

export function NavbarView({ pathname }: { pathname: string | null }) {
  return (
    <header className="sticky top-0 z-40 border-b border-kb-line bg-background/95 backdrop-blur">
      <div className="kb-shell flex min-h-(--kb-header-height) items-center justify-between gap-2 sm:gap-5">
        {/* Named by its visible text, plus "home" for screen readers (WCAG 2.5.3). */}
        <Link
          href="/"
          className="flex shrink-0 items-center gap-2 rounded-lg text-kb-heading focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus sm:gap-3"
        >
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-unh-primary text-unh-secondary sm:size-10 sm:rounded-xl">
            <BookOpenIcon aria-hidden="true" className="size-4.5 sm:size-5.5" />
          </span>
          <span className="whitespace-nowrap">
            <span className="block text-[0.625rem] leading-tight font-semibold text-kb-muted sm:text-[0.6875rem]">
              University of New Haven
            </span>{" "}
            <span className="block text-[0.8125rem] leading-tight font-bold tracking-tight sm:text-base">
              Knowledge Base
            </span>
            <span className="sr-only">, home</span>
          </span>
        </Link>

        {/* Phones get 44px buttons; the theme switch moves into the menu there so they fit at 320px. */}
        <div className="flex shrink-0 items-center gap-2">
          <nav aria-label="Main navigation" className="mr-4 hidden items-center gap-6 md:flex">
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
          className="size-11 min-w-11 border border-kb-line bg-kb-panel text-kb-heading data-[hovered=true]:bg-kb-hover sm:size-9 sm:min-w-9"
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
              <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg px-3 text-[0.9375rem] font-semibold text-kb-heading">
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
