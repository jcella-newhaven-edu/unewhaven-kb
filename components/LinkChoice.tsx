"use client";

import { useEffect } from "react";

/**
 * The link last clicked anywhere on the site: its path, and the data-link-group value of the
 * nearest element around it that has one (null if none). A page that opens after a link click
 * can read it to put keyboard focus somewhere sensible, as app/topics/topic-focus.tsx does, even
 * when the link was on a page that knows nothing about it, such as a home page topic card.
 */
export type LinkChoice = { pathname: string; group: string | null };

let last: LinkChoice | null = null;

/** The link clicked since the last call, if any; clears it, so a later page never acts on it again. */
export function takeLinkChoice(): LinkChoice | null {
  const choice = last;
  last = null;
  return choice;
}

function record(event: MouseEvent) {
  const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
  last = link
    ? { pathname: new URL(link.href).pathname, group: link.closest("[data-link-group]")?.getAttribute("data-link-group") ?? null }
    : null;
}

/** Mounted once, in the root layout, so it outlives every page. Renders nothing. */
export default function LinkChoiceRecorder() {
  useEffect(() => {
    // Capture, so the click is recorded before the link's own handler starts the navigation.
    document.addEventListener("click", record, true);
    return () => document.removeEventListener("click", record, true);
  }, []);
  return null;
}
