"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * The admin menu bar. Below 42rem its links, name and Sign out are one row that scrolls
 * sideways; this scrolls that row so the current page's link shows when the page opens.
 */
export default function AdminBar({ className, children }: { className: string; children: ReactNode }) {
  const bar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = bar.current;
    const current = element?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!element || !current || element.scrollWidth <= element.clientWidth) return;
    const barBox = element.getBoundingClientRect();
    const linkBox = current.getBoundingClientRect();
    if (linkBox.left >= barBox.left && linkBox.right <= barBox.right) return;
    // Centre the link in the row. Set directly, so it never animates.
    element.scrollLeft += linkBox.left - barBox.left - (barBox.width - linkBox.width) / 2;
  }, []);

  return <div ref={bar} className={className}>{children}</div>;
}
