"use client";

import type { MouseEvent } from "react";

/** The admin pages' page column, beside the admin menu (app/admin/admin-menu.tsx). */
export const ADMIN_PAGE_ID = "kb-admin-page";

/**
 * "Skip to content", the first thing on every page, shown when it has keyboard focus. It goes to
 * the page's content (#kb-content, after the header and alerts). On a signed-in admin page that
 * would still leave the admin menu's dozen links before the page, so there it goes to the page
 * column instead, past the menu. Without scripts it goes to #kb-content, as on every other page.
 */
export default function SkipLink() {
  function onClick(event: MouseEvent<HTMLAnchorElement>) {
    const page = document.getElementById(ADMIN_PAGE_ID);
    if (!page) return;
    event.preventDefault();
    page.focus({ preventScroll: true });
    // Scrolled to the top of the page column, clear of the sticky header (html's scroll padding).
    page.scrollIntoView({ block: "start" });
  }

  return (
    <a
      href="#kb-content"
      onClick={onClick}
      className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-(--kb-z-skip) focus:rounded-lg focus:bg-background focus:px-4 focus:py-2 focus:text-link focus:outline-2 focus:outline-focus"
    >
      Skip to content
    </a>
  );
}
