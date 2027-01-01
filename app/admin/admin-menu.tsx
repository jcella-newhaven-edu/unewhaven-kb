"use client";

import { createContext, useCallback, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent, type ReactElement, type ReactNode } from "react";
import { Button } from "@heroui/react";
import { ChevronDownIcon } from "@heroicons/react/20/solid";
import { ArrowRightStartOnRectangleIcon, Bars3Icon, ChevronDoubleLeftIcon, ChevronDoubleRightIcon, UserIcon } from "@heroicons/react/24/outline";
import { Button as AriaButton } from "react-aria-components/Button";
import { Focusable } from "react-aria-components/Focusable";
import { Link } from "react-aria-components/Link";
import type { AdminRole } from "@/lib/admin/roles";
import { roleLabel } from "@/lib/admin/roles";
import { ADMIN_MENU_COOKIE, initialsOf, parseAdminMenuCookie, serializeAdminMenuCookie } from "./admin-menu-state";
import { readPreferenceCookie } from "./preference-cookie";
import { navItems, sectionLabel, visibleNavGroups, type AdminSection, type NavSection } from "./admin-nav";
import { IconTooltip } from "./icon-tooltip";
import { minWidthQuery } from "@/lib/breakpoints";
import { ADMIN_PAGE_ID } from "@/components/SkipLink";

// Everything that only applies to the collapsed menu is behind lg: narrower than that the
// menu is the Menu button's panel, which always has its labels whatever the cookie says. Class names
// are written out in full so Tailwind finds them.

// A menu link. The current page is marked by a shaded background and a bold label only, never an
// edge bar or a line, in both the full and the collapsed menu. Inside the phone menu's panel, which
// is already shaded, its shade is a step darker. Only the other links get the hover tint, so a
// hovered link can't look current. The focus outline is drawn inside the link, so the menu's
// scrolling column doesn't clip it. 44px tall in the phone menu and on touch screens.
const menuLink = "flex min-h-10 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-semibold text-kb-muted not-aria-[current=page]:hover:bg-kb-hover not-aria-[current=page]:hover:text-kb-heading aria-[current=page]:bg-kb-highlight aria-[current=page]:font-bold aria-[current=page]:text-kb-heading max-lg:min-h-11 pointer-coarse:min-h-11 max-lg:aria-[current=page]:bg-kb-line kb-focus-inset";
// In the icon rail a link is a 48px-wide square-ish button, centred, with only its icon showing.
const railItem = "lg:mx-auto lg:w-12 lg:justify-center lg:gap-0 lg:px-0";
// A label that's visible in the full menu and read by screen readers only in the rail, so the link
// or button keeps it as its accessible name. One line, so it doesn't wrap while the column widens.
const railLabel = (collapsed: boolean) => `min-w-0 truncate ${collapsed ? "lg:sr-only" : ""}`;
// The browser's copy of the choice. Kept here as well as in the cookie, so it still applies on this
// page, and on pages the router shows from its cache, if the browser refuses the cookie.
let chosen: boolean | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function writeCollapsed(collapsed: boolean) {
  chosen = collapsed;
  document.cookie = serializeAdminMenuCookie(collapsed, location.protocol === "https:");
  for (const listener of listeners) listener();
}

/** Forgets this page's choice, as a new page load would. For tests. */
export function forgetAdminMenuChoice() {
  chosen = null;
}

/**
 * Whether the menu is collapsed. While hydrating it's what the server rendered with (from the
 * cookie), so the first paint is right and nothing changes on hydration; afterwards it's the
 * browser's, which only differs if the choice changed since the page was rendered.
 */
function useCollapsed(initial: boolean) {
  const collapsed = useSyncExternalStore(subscribe, () => {
    if (chosen !== null) return chosen;
    const cookie = readPreferenceCookie(ADMIN_MENU_COOKIE);
    return cookie === null ? initial : parseAdminMenuCookie(cookie);
  }, () => initial);
  const toggle = useCallback(() => writeCollapsed(!collapsed), [collapsed]);
  return [collapsed, toggle] as const;
}

// The same width as the lg: classes that make the menu a column (lib/breakpoints.ts).
const wideQuery = minWidthQuery("lg");

function subscribeWide(listener: () => void) {
  const query = window.matchMedia(wideQuery);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

/** Whether the menu is the column beside the page (64rem and up), where the rail's tooltips apply. */
function useWide() {
  return useSyncExternalStore(subscribeWide, () => window.matchMedia(wideQuery).matches, () => false);
}

/**
 * A rail item's name, shown beside it on hover and keyboard focus, only while the menu is collapsed
 * to its icons. Escape hides it. The item keeps its own accessible name. The rail sticks under the
 * site header, but a page scroll still closes a tooltip (React Aria closes it on any scroll around
 * its trigger), so IconTooltip opens it again while the item keeps keyboard focus.
 */
function RailTooltip({ label, enabled, children }: { label: string; enabled: boolean; children: ReactElement }) {
  return <IconTooltip label={label} placement="end" isDisabled={!enabled}>{children}</IconTooltip>;
}

/**
 * Whether the admin menu is collapsed to its icon rail, for the controls drawn inside it, such as
 * the version line. `collapsed` is the browser's choice, which only applies from 64rem, so classes
 * that depend on it are behind lg:; `rail` is whether the rail is showing now.
 */
export const AdminMenuRail = createContext({ collapsed: false, rail: false });

type AdminMenuProps = {
  role: AdminRole;
  section: AdminSection;
  displayName: string;
  /** Whether the menu was collapsed when the server rendered the page, from the cookie. */
  initialCollapsed: boolean;
  /** The version line, at the end of the menu. */
  version?: ReactNode;
  /** The page, beside the menu. */
  children: ReactNode;
};

/**
 * A signed-in admin page's frame: the grouped admin menu and the page. From 64rem the menu is the
 * column to the left of the page, and its links stay in view while the page scrolls. A button at
 * its top collapses it to a rail of icons, each named in a tooltip, and the page takes the room;
 * the choice is kept in a cookie (admin-menu-state.ts) that the server reads, so the next page
 * starts the same way. Narrower than 64rem it's one Menu button above the page, naming the current
 * page, that opens the same links under it, always with their labels. The button is a disclosure:
 * Escape closes it and puts focus back on the button, and following a link closes it. The version
 * line comes last, after the signed-in name and Sign out.
 */
export function AdminMenu({ role, section, displayName, initialCollapsed, version, children }: AdminMenuProps) {
  const [open, setOpen] = useState(false);
  const [collapsed, toggleCollapsed] = useCollapsed(initialCollapsed);
  const isWide = useWide();
  const tips = collapsed && isWide;
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const navId = useId();
  const current = section in navItems ? navItems[section as NavSection] : null;
  const CurrentIcon = current?.icon;
  const roleText = roleLabel(role);
  const initials = initialsOf(displayName);
  const toggleLabel = collapsed ? "Expand menu" : "Collapse menu";
  const ToggleIcon = collapsed ? ChevronDoubleRightIcon : ChevronDoubleLeftIcon;

  // Only keys pressed in the menu: React passes on keys from the version line's What's new dialog
  // too (see onClick), and the dialog leaves an Escape with a modifier to go on.
  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
    if (event.key !== "Escape" || !open) return;
    event.preventDefault();
    setOpen(false);
    button.current?.focus();
  }

  // Listened for while the click goes down to the link (onClickCapture): the links are React Aria
  // links, which navigate with the App Router and stop the click from bubbling up. Only links in the
  // panel itself: React passes on clicks from the version line's What's new dialog too, which is
  // drawn outside the panel but is its child in React, and closing the menu behind the dialog would
  // hide the button the dialog gives focus back to.
  function onClick(event: MouseEvent<HTMLElement>) {
    if (!(event.target instanceof Element) || !event.currentTarget.contains(event.target)) return;
    if (event.target.closest("a")) setOpen(false);
  }

  return (
    <div
      data-admin-frame=""
      data-menu={collapsed ? "collapsed" : "expanded"}
      // The column's width eases when motion is allowed; with reduced motion it changes at once.
      className={`lg:grid motion-safe:lg:transition-[grid-template-columns,column-gap] motion-safe:lg:duration-200 motion-safe:lg:ease-out ${collapsed ? "lg:grid-cols-[4.5rem_minmax(0,1fr)] lg:gap-x-8" : "lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-x-10"}`}
    >
      <div
        data-admin-menu=""
        onKeyDown={onKeyDown}
        className="mb-5 rounded-xl border border-kb-line bg-kb-panel lg:mb-0 lg:rounded-none lg:border-0 lg:bg-transparent"
      >
        {/* Sticky under the site header, scrolling on its own if the window is too short for it
            (kb-rail), 1.75rem down, the admin pages' top padding. */}
        <div className="[--kb-rail-gap:1.75rem] lg:kb-rail lg:-m-1 lg:overflow-x-hidden lg:overscroll-contain lg:p-1">
          <button
            ref={button}
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((shown) => !shown)}
            className="group flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-xl px-3 text-start kb-focus-inset lg:hidden"
          >
            <Bars3Icon aria-hidden="true" className="size-5 shrink-0 text-kb-muted" />
            <span className="text-sm font-semibold text-kb-muted">Menu</span>
            <span aria-hidden="true" className="h-5 w-px shrink-0 bg-kb-line" />
            <span className="flex min-w-0 items-center gap-2 text-sm font-bold text-kb-heading">
              {CurrentIcon && <CurrentIcon aria-hidden="true" className="size-5 shrink-0" />}
              <span className="truncate"><span className="sr-only">, current page: </span>{sectionLabel(section)}</span>
            </span>
            <ChevronDownIcon aria-hidden="true" className="ms-auto size-5 shrink-0 text-kb-muted group-aria-expanded:rotate-180 motion-safe:transition-transform" />
          </button>
          <div
            id={panelId}
            onClickCapture={onClick}
            className={`grid gap-4 border-t border-kb-line px-1.5 pt-4 pb-3 lg:border-0 lg:p-0 ${collapsed ? "lg:gap-3" : "lg:gap-4"} ${open ? "" : "max-lg:hidden"}`}
          >
            {/* Collapses the column to its icons and back, from 64rem only. Its name says what it
                does next; aria-expanded says whether the menu's labels are showing. */}
            <RailTooltip label={toggleLabel} enabled={tips}>
              <AriaButton
                data-menu-toggle=""
                aria-expanded={!collapsed}
                aria-controls={navId}
                onPress={toggleCollapsed}
                className={`flex min-h-10 w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-start text-sm font-semibold text-kb-muted hover:bg-kb-hover hover:text-kb-heading pointer-coarse:min-h-11 max-lg:hidden kb-focus-inset ${collapsed ? railItem : ""}`}
              >
                <ToggleIcon aria-hidden="true" className="size-5 shrink-0 rtl:-scale-x-100" />
                <span className={railLabel(collapsed)}>{toggleLabel}</span>
              </AriaButton>
            </RailTooltip>
            <nav id={navId} aria-label="Administration" className={`grid gap-5 ${collapsed ? "lg:gap-2" : ""}`}>
              {visibleNavGroups(role).map(({ label, items }) => {
                const labelId = `admin-menu-${label.toLowerCase()}`;
                return (
                  <div key={label} className="grid gap-1">
                    {/* In the rail the group's heading is a thin line, and still names its list for screen readers. */}
                    {collapsed && <span aria-hidden="true" data-menu-separator="" className="mx-3 my-1 hidden h-px bg-kb-line lg:block" />}
                    <span id={labelId} className={`px-3 text-xs font-semibold tracking-wider text-kb-muted uppercase ${collapsed ? "lg:sr-only" : ""}`}>{label}</span>
                    <ul aria-labelledby={labelId} className="grid gap-0.5">
                      {items.map(({ id, label: itemLabel, href, icon: Icon }) => (
                        <li key={id}>
                          <RailTooltip label={itemLabel} enabled={tips}>
                            <Link href={href} aria-current={id === section ? "page" : undefined} className={`${menuLink} ${collapsed ? railItem : ""}`}>
                              <Icon aria-hidden="true" className="size-5 shrink-0" />
                              <span className={railLabel(collapsed)}>{itemLabel}</span>
                            </Link>
                          </RailTooltip>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </nav>
            <div
              data-menu-account=""
              className={`mx-1.5 flex min-w-0 items-center justify-between gap-3 border-t border-kb-line px-1.5 pt-3 lg:mx-3 lg:px-0 lg:pt-4 ${collapsed ? "lg:flex-col lg:justify-start lg:gap-2" : ""}`}
            >
              {/* In the rail the name and role are a badge of initials, named in its tooltip. */}
              {collapsed && (
                <RailTooltip label={`${displayName}, ${roleText}`} enabled={tips}>
                  <Focusable>
                    <span
                      role="img"
                      tabIndex={0}
                      aria-label={`Signed in as ${displayName}, ${roleText}`}
                      data-menu-avatar=""
                      className={`hidden size-9 shrink-0 cursor-default items-center justify-center rounded-full bg-kb-highlight text-xs font-bold text-kb-heading pointer-coarse:size-11 lg:inline-flex kb-focus-inset`}
                    >
                      {initials ? <span aria-hidden="true">{initials}</span> : <UserIcon aria-hidden="true" className="size-5" />}
                    </span>
                  </Focusable>
                </RailTooltip>
              )}
              <div className={`grid min-w-0 wrap-anywhere text-sm leading-snug font-bold text-kb-heading ${collapsed ? "lg:hidden" : ""}`}>
                <span>{displayName}</span>
                <span className="text-xs leading-snug font-medium text-kb-muted">{roleText}</span>
              </div>
              <form action="/api/admin/auth/logout" method="post" className="shrink-0">
                <RailTooltip label="Sign out" enabled={tips}>
                  <Button
                    type="submit"
                    variant="secondary"
                    size="sm"
                    className={`max-lg:min-h-11 pointer-coarse:min-h-11 ${collapsed ? "lg:size-9 lg:min-w-9 lg:px-0 pointer-coarse:min-w-11" : ""}`}
                  >
                    {collapsed && <ArrowRightStartOnRectangleIcon aria-hidden="true" className="hidden size-5 shrink-0 lg:block rtl:-scale-x-100" />}
                    <span className={collapsed ? "lg:sr-only" : ""}>Sign out</span>
                  </Button>
                </RailTooltip>
              </form>
            </div>
            {version && <AdminMenuRail value={{ collapsed, rail: tips }}>{version}</AdminMenuRail>}
          </div>
        </div>
      </div>
      {/* Where "Skip to content" goes on an admin page, past the menu (components/SkipLink.tsx). */}
      <div id={ADMIN_PAGE_ID} tabIndex={-1} className="min-w-0 focus:outline-none">{children}</div>
    </div>
  );
}
