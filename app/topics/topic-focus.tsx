"use client";

import { useEffect } from "react";
import { takeLinkChoice } from "@/components/LinkChoice";

// The data-link-group value of the wide-screen topic list in topic-browser.tsx, whose chosen link
// takes focus again after the page changes. Written out there rather than imported: a server
// component importing a value from this "use client" module gets a client reference, not the string.
const TOPIC_NAV_GROUP = "topic-nav";

const isShown = (element: HTMLElement) =>
  typeof element.checkVisibility === "function" ? element.checkVisibility() : element.getClientRects().length > 0;

/**
 * Keeps keyboard focus on the page when a link opens a Topics page. Every topic is its own page,
 * so the link that was chosen goes away with the old page and focus would be left on <body>. A
 * link in the wide-screen topic list hands focus to the same link in the new list, so the list
 * can be stepped through; any other link (the phone menu, a breadcrumb, Only this topic, a
 * subtopic heading, a home page topic card, an article's breadcrumb or topic list) hands it to
 * the new page's heading, with the id headingId. LinkChoiceRecorder in the root layout records
 * the click, wherever it was.
 *
 * This also matters for screen readers. Next's route announcer runs before a topic page's title
 * has streamed in, so it reads out the heading still on screen, which is the previous page's.
 * Moving focus to something that names the new page makes that name the last thing they hear.
 *
 * Nothing happens on a page's first load, after the back or forward button, or when focus is
 * still somewhere, such as a header link.
 */
export default function TopicFocus({ headingId }: { headingId: string }) {
  useEffect(() => {
    const choice = takeLinkChoice();
    const active = document.activeElement;
    // A click that led here, not to another page first.
    if (choice && choice.pathname === window.location.pathname && (!active || active === document.body)) {
      const navLink = choice.group === TOPIC_NAV_GROUP
        ? document.querySelector<HTMLElement>(`[data-link-group="${TOPIC_NAV_GROUP}"] a[aria-current="page"]`)
        : null;
      const target = navLink && isShown(navLink) ? navLink : document.getElementById(headingId);
      target?.focus({ preventScroll: true });
    }
  }, [headingId]);

  return null;
}
