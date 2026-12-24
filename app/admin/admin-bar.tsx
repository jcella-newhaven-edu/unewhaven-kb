"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * The admin menu's links. Below 42rem they're one row that scrolls sideways; this scrolls that
 * row so the current page's link shows when the page opens, and fades its end edge while more
 * links are off to the right.
 */
export default function AdminBar({ className, children }: { className: string; children: ReactNode }) {
  const bar = useRef<HTMLElement>(null);
  const [more, setMore] = useState(false);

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

    // A pixel of slack, as scrollLeft can be fractional when the page is zoomed.
    const update = () => setMore(element.scrollLeft + element.clientWidth < element.scrollWidth - 1);
    update();
    element.addEventListener("scroll", update, { passive: true });
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    resize?.observe(element);
    return () => {
      element.removeEventListener("scroll", update);
      resize?.disconnect();
    };
  }, []);

  return (
    <nav ref={bar} aria-label="Administration" data-more={more || undefined} className={className}>
      {children}
    </nav>
  );
}
