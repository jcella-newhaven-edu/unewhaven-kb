"use client";

import { useEffect, useRef } from "react";

/**
 * Tells screen readers what a new topic choice shows, and keeps keyboard focus on the page.
 * Choosing a topic is a client-side navigation that leaves the H1 and, often, the page title's
 * start unchanged, so Next's route announcer says nothing new. This live region says
 * `message` instead, but only when it changes after the page has loaded, never on the first
 * render. If the link that was chosen went away with the old list (the phone picker, a
 * breadcrumb or an Only this topic link), focus would be left on <body>, so it moves to the
 * heading with the id focusId. A sidebar link stays where it is, so it keeps focus there.
 */
export default function SelectionChange({ message, focusId }: { message: string; focusId: string }) {
  const region = useRef<HTMLParagraphElement>(null);
  const shown = useRef(message);

  useEffect(() => {
    if (shown.current === message) return;
    shown.current = message;
    // Set directly, so React never renders the text on the server or on the first load.
    if (region.current) region.current.textContent = message;
    const keepFocus = () => {
      const active = document.activeElement;
      if (!active || active === document.body) document.getElementById(focusId)?.focus({ preventScroll: true });
    };
    keepFocus();
    // The breadcrumb is its own Suspense boundary and can be replaced a moment after this list,
    // taking a focused "All guides" link with it, so look again shortly after.
    const timers = [50, 200, 500].map((ms) => window.setTimeout(keepFocus, ms));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [message, focusId]);

  return <p ref={region} aria-live="polite" aria-atomic="true" className="sr-only" />;
}
