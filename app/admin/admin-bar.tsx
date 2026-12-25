"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useScrollEdges } from "./use-scroll-edges";

/**
 * The admin menu's links. Below 42rem they're one row that scrolls sideways; this scrolls that
 * row so the current page's link shows when the page opens, and marks the row while links are
 * hidden off either edge: data-before while some are off to the left, data-more while some are
 * off to the right. The shell fades those edges.
 */
export default function AdminBar({ className, children }: { className: string; children: ReactNode }) {
  const bar = useRef<HTMLElement>(null);

  // Runs before useScrollEdges's first measurement, so that sees the centred row.
  useEffect(() => {
    const element = bar.current;
    if (!element) return;
    const current = element.querySelector<HTMLElement>('[aria-current="page"]');
    if (current && element.scrollWidth > element.clientWidth) {
      const barBox = element.getBoundingClientRect();
      const linkBox = current.getBoundingClientRect();
      if (linkBox.left < barBox.left || linkBox.right > barBox.right) {
        // Centre the link in the row. Set directly, so it never animates.
        element.scrollLeft += linkBox.left - barBox.left - (barBox.width - linkBox.width) / 2;
      }
    }
  }, []);

  const { before, more } = useScrollEdges(bar);

  return (
    <nav ref={bar} aria-label="Administration" data-before={before || undefined} data-more={more || undefined} className={className}>
      {children}
    </nav>
  );
}
