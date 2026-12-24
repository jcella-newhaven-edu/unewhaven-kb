"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button, Popover } from "@heroui/react";
import { ArrowUpRightIcon, Bars3Icon, BookOpenIcon } from "@heroicons/react/24/outline";
import { IT_SUPPORT_URL } from "@/lib/site-links";
import { NavbarSearchTrigger } from "./SearchDialog";
import ThemeToggle from "./ThemeToggle";

/** The site's main links, in the order both the desktop nav and the phone menu show them. */
export const NAV_ITEMS = [
  { label: "Topics", href: "/topics" },
  { label: "All guides", href: "/articles" },
  { label: "Help Desk", href: IT_SUPPORT_URL, external: true },
] as const satisfies readonly { label: string; href: string; external?: true }[];

type NavItem = (typeof NAV_ITEMS)[number];

/** "page" on the section's own page, "true" anywhere inside it, such as an article under /articles. */
export function navCurrent(href: string, pathname: string | null): "page" | "true" | undefined {
  if (!pathname || !href.startsWith("/")) return undefined;
  if (pathname === href) return "page";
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
  return (
    <Link href={item.href} aria-current={current} className={`${className} ${current ? "underline" : ""}`} onClick={onNavigate}>
      {item.label}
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

function CurrentNavbar() {
  return <NavbarView pathname={usePathname()} />;
}

export function NavbarView({ pathname }: { pathname: string | null }) {
  return (
    <header className="sticky top-0 z-40 border-b border-kb-line bg-background/95 backdrop-blur">
      <div className="kb-shell flex min-h-(--kb-header-height) items-center justify-between gap-2 sm:gap-5">
        <Link
          href="/"
          aria-label="IT Knowledge Base homepage"
          className="flex shrink-0 items-center gap-2 rounded-lg text-kb-heading focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus sm:gap-3"
        >
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-unh-primary text-unh-secondary sm:size-10 sm:rounded-xl">
            <BookOpenIcon aria-hidden="true" className="size-4.5 sm:size-5.5" />
          </span>
          <span className="whitespace-nowrap">
            <span className="block text-[0.625rem] leading-tight font-semibold text-kb-muted sm:text-[0.6875rem]">
              University of New Haven
            </span>
            <span className="block text-[0.8125rem] leading-tight font-bold tracking-tight sm:text-base">
              Knowledge Base
            </span>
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
