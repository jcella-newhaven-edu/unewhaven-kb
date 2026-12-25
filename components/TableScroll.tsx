"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * The sideways-scrolling region around an article table. It is named and takes keyboard focus,
 * like code blocks, and marks itself while columns are hidden: data-more shades the end edge
 * while there are more columns to scroll to, and data-scrolled shades the sticky first column's
 * edge once columns have scrolled under it.
 */
export default function TableScroll({ label, children }: { label: string; children: ReactNode }) {
  const region = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ scrolled: false, more: false });

  useEffect(() => {
    const element = region.current;
    if (!element) return;
    // A pixel of slack, as scrollLeft can be fractional when the page is zoomed. Math.abs, as
    // scrollLeft counts down from 0 in right-to-left text.
    const update = () => {
      const offset = Math.abs(element.scrollLeft);
      const scrolled = offset > 1;
      const more = offset + element.clientWidth < element.scrollWidth - 1;
      setEdges((old) => old.scrolled === scrolled && old.more === more ? old : { scrolled, more });
      // The first column stays put, so a link tabbed to in a later column must scroll clear of it.
      const first = element.querySelector<HTMLElement>("tr > :first-child");
      element.style.scrollPaddingInlineStart = first ? `${first.offsetWidth}px` : "";
    };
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
    <div
      data-scrolled={edges.scrolled || undefined}
      data-more={edges.more || undefined}
      className="group/table relative my-5 max-w-full rounded-lg border border-kb-line has-[[role=region]:focus-visible]:outline-2 has-[[role=region]:focus-visible]:outline-offset-2 has-[[role=region]:focus-visible]:outline-focus"
    >
      <div ref={region} tabIndex={0} role="region" aria-label={label} className="overflow-x-auto rounded-[inherit] outline-none">
        {children}
      </div>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 end-0 w-5 rounded-e-[inherit] bg-linear-to-l from-[color-mix(in_srgb,var(--kb-heading)_18%,transparent)] to-transparent opacity-0 group-data-[more]/table:opacity-100 motion-safe:transition-opacity rtl:bg-linear-to-r"
      />
    </div>
  );
}
