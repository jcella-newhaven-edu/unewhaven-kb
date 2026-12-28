"use client";

import { useCallback, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent, type ReactElement, type ReactNode } from "react";
import { Button, Tooltip } from "@heroui/react";
import { ChevronDownIcon } from "@heroicons/react/16/solid";
import { ArrowRightStartOnRectangleIcon, Bars3Icon, ChevronDoubleLeftIcon, ChevronDoubleRightIcon, UserIcon } from "@heroicons/react/24/outline";
import { Button as AriaButton } from "react-aria-components/Button";
import { Focusable } from "react-aria-components/Focusable";
import { Link } from "react-aria-components/Link";
import type { AdminRole } from "@/lib/admin/roles";
import { roleLabel } from "@/lib/admin/roles";
import { ADMIN_MENU_COOKIE, initialsOf, parseAdminMenuCookie, serializeAdminMenuCookie } from "./admin-menu-state";
import { navItems, sectionLabel, visibleNavGroups, type AdminSection, type NavSection } from "./admin-nav";

// Everything that only applies to the collapsed menu is behind min-[64rem]: narrower than that the
// menu is the Menu button's panel, which always has its labels whatever the cookie says. Class names
// are written out in full so Tailwind finds them.

// A menu link. The current page is marked by a shaded background and a bold label only, never an
// edge bar or a line, in both the full and the collapsed menu. Inside the phone menu's panel, which
// is already shaded, its shade is a step darker. Only the other links get the hover tint, so a
// hovered link can't look current. The focus outline is drawn inside the link, so the menu's
// scrolling column doesn't clip it. 44px tall in the phone menu and on touch screens.
const menuLink = "flex min-h-10 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-semibold text-kb-muted not-aria-[current=page]:hover:bg-kb-hover not-aria-[current=page]:hover:text-kb-heading aria-[current=page]:bg-kb-highlight aria-[current=page]:font-bold aria-[current=page]:text-kb-heading max-[64rem]:min-h-11 pointer-coarse:min-h-11 max-[64rem]:aria-[current=page]:bg-kb-line focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus";
// In the icon rail a link is a 48px-wide square-ish button, centred, with only its icon showing.
const railItem = "min-[64rem]:mx-auto min-[64rem]:w-12 min-[64rem]:justify-center min-[64rem]:gap-0 min-[64rem]:px-0";
// A label that's visible in the full menu and read by screen readers only in the rail, so the link
// or button keeps it as its accessible name. One line, so it doesn't wrap while the column widens.
const railLabel = (collapsed: boolean) => `min-w-0 truncate ${collapsed ? "min-[64rem]:sr-only" : ""}`;
const focusRing = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus";

// The browser's copy of the choice. Kept here as well as in the cookie, so it still applies on this
// page, and on pages the router shows from its cache, if the browser refuses the cookie.
let chosen: boolean | null = null;
const listeners = new Set<() => void>();

function readCookie() {
  for (const part of document.cookie.split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === ADMIN_MENU_COOKIE) return value.join("=");
  }
  return null;
}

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
    const cookie = readCookie();
    return cookie === null ? initial : parseAdminMenuCookie(cookie);
  }, () => initial);
  const toggle = useCallback(() => writeCollapsed(!collapsed), [collapsed]);
  return [collapsed, toggle] as const;
}

const wideQuery = "(min-width: 64rem)";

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
 * to its icons. Escape hides it. The item keeps its own accessible name.
 */
function RailTooltip({ label, enabled, children }: { label: string; enabled: boolean; children: ReactElement }) {
  return (
    <Tooltip delay={300} isDisabled={!enabled}>
      {children}
      <Tooltip.Content placement="end">{label}</Tooltip.Content>
    </Tooltip>
  );
}

type AdminMenuProps = {
  role: AdminRole;
  section: AdminSection;
  displayName: string;
  /** Whether the menu was collapsed when the server rendered the page, from the cookie. */
  initialCollapsed: boolean;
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
 * Escape closes it and puts focus back on the button, and following a link closes it.
 */
export function AdminMenu({ role, section, displayName, initialCollapsed, children }: AdminMenuProps) {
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

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== "Escape" || !open) return;
    event.preventDefault();
    setOpen(false);
    button.current?.focus();
  }

  // Listened for while the click goes down to the link (onClickCapture): the links are React Aria
  // links, which navigate with the App Router and stop the click from bubbling up.
  function onClick(event: MouseEvent) {
    if (event.target instanceof Element && event.target.closest("a")) setOpen(false);
  }

  return (
    <div
      data-admin-frame=""
      data-menu={collapsed ? "collapsed" : "expanded"}
      // The column's width eases when motion is allowed; with reduced motion it changes at once.
      className={`min-[64rem]:grid motion-safe:min-[64rem]:transition-[grid-template-columns,column-gap] motion-safe:min-[64rem]:duration-200 motion-safe:min-[64rem]:ease-out ${collapsed ? "min-[64rem]:grid-cols-[4.5rem_minmax(0,1fr)] min-[64rem]:gap-x-8" : "min-[64rem]:grid-cols-[14rem_minmax(0,1fr)] min-[64rem]:gap-x-10"}`}
    >
      <div
        data-admin-menu=""
        onKeyDown={onKeyDown}
        className="mb-5 rounded-xl border border-kb-line bg-kb-panel min-[64rem]:mb-0 min-[64rem]:rounded-none min-[64rem]:border-0 min-[64rem]:bg-transparent"
      >
        {/* Sticky under the site header, scrolling on its own if the window is too short for it. */}
        <div className="min-[64rem]:sticky min-[64rem]:top-[calc(var(--kb-header-height)+1.75rem)] min-[64rem]:-m-1 min-[64rem]:max-h-[calc(100dvh-var(--kb-header-height)-3rem)] min-[64rem]:overflow-x-hidden min-[64rem]:overflow-y-auto min-[64rem]:overscroll-contain min-[64rem]:p-1 min-[64rem]:scrollbar-thin">
          <button
            ref={button}
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((shown) => !shown)}
            className="group flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-xl px-3 text-start focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus min-[64rem]:hidden"
          >
            <Bars3Icon aria-hidden="true" className="size-5 shrink-0 text-kb-muted" />
            <span className="text-sm font-semibold text-kb-muted">Menu</span>
            <span aria-hidden="true" className="h-5 w-px shrink-0 bg-kb-line" />
            <span className="flex min-w-0 items-center gap-2 text-sm font-bold text-kb-heading">
              {CurrentIcon && <CurrentIcon aria-hidden="true" className="size-[1.125rem] shrink-0" />}
              <span className="truncate"><span className="sr-only">, current page: </span>{sectionLabel(section)}</span>
            </span>
            <ChevronDownIcon aria-hidden="true" className="ms-auto size-5 shrink-0 text-kb-muted group-aria-expanded:rotate-180 motion-safe:transition-transform" />
          </button>
          <div
            id={panelId}
            onClickCapture={onClick}
            className={`grid gap-4 border-t border-kb-line px-1.5 pt-4 pb-3 min-[64rem]:border-0 min-[64rem]:p-0 ${collapsed ? "min-[64rem]:gap-3" : "min-[64rem]:gap-4"} ${open ? "" : "max-[64rem]:hidden"}`}
          >
            {/* Collapses the column to its icons and back, from 64rem only. Its name says what it
                does next; aria-expanded says whether the menu's labels are showing. */}
            <RailTooltip label={toggleLabel} enabled={tips}>
              <AriaButton
                data-menu-toggle=""
                aria-expanded={!collapsed}
                aria-controls={navId}
                onPress={toggleCollapsed}
                className={`flex min-h-10 w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-start text-sm font-semibold text-kb-muted hover:bg-kb-hover hover:text-kb-heading pointer-coarse:min-h-11 max-[64rem]:hidden ${focusRing} ${collapsed ? railItem : ""}`}
              >
                <ToggleIcon aria-hidden="true" className="size-5 shrink-0 rtl:-scale-x-100" />
                <span className={railLabel(collapsed)}>{toggleLabel}</span>
              </AriaButton>
            </RailTooltip>
            <nav id={navId} aria-label="Administration" className={`grid gap-5 ${collapsed ? "min-[64rem]:gap-2" : ""}`}>
              {visibleNavGroups(role).map(({ label, items }) => {
                const labelId = `admin-menu-${label.toLowerCase()}`;
                return (
                  <div key={label} className="grid gap-1">
                    {/* In the rail the group's heading is a thin line, and still names its list for screen readers. */}
                    {collapsed && <span aria-hidden="true" data-menu-separator="" className="mx-3 my-1 hidden h-px bg-kb-line min-[64rem]:block" />}
                    <span id={labelId} className={`px-3 text-xs font-semibold tracking-[0.06em] text-kb-muted uppercase ${collapsed ? "min-[64rem]:sr-only" : ""}`}>{label}</span>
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
              className={`mx-1.5 flex min-w-0 items-center justify-between gap-3 border-t border-kb-line px-1.5 pt-3 min-[64rem]:mx-3 min-[64rem]:px-0 min-[64rem]:pt-4 ${collapsed ? "min-[64rem]:flex-col min-[64rem]:justify-start min-[64rem]:gap-2" : ""}`}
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
                      className={`hidden size-9 shrink-0 cursor-default items-center justify-center rounded-full bg-kb-highlight text-xs font-bold text-kb-heading pointer-coarse:size-11 min-[64rem]:inline-flex ${focusRing}`}
                    >
                      {initials ? <span aria-hidden="true">{initials}</span> : <UserIcon aria-hidden="true" className="size-5" />}
                    </span>
                  </Focusable>
                </RailTooltip>
              )}
              <div className={`grid min-w-0 wrap-anywhere text-sm leading-[1.3] font-[650] text-kb-heading ${collapsed ? "min-[64rem]:hidden" : ""}`}>
                <span>{displayName}</span>
                <span className="text-xs leading-[1.3] font-medium text-kb-muted">{roleText}</span>
              </div>
              <form action="/api/admin/auth/logout" method="post" className="shrink-0">
                <RailTooltip label="Sign out" enabled={tips}>
                  <Button
                    type="submit"
                    variant="secondary"
                    size="sm"
                    className={`max-[64rem]:min-h-11 pointer-coarse:min-h-11 ${collapsed ? "min-[64rem]:size-9 min-[64rem]:min-w-9 min-[64rem]:px-0 pointer-coarse:min-w-11" : ""}`}
                  >
                    {collapsed && <ArrowRightStartOnRectangleIcon aria-hidden="true" className="hidden size-[1.125rem] shrink-0 min-[64rem]:block rtl:-scale-x-100" />}
                    <span className={collapsed ? "min-[64rem]:sr-only" : ""}>Sign out</span>
                  </Button>
                </RailTooltip>
              </form>
            </div>
          </div>
        </div>
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
