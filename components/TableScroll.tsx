"use client";

import { useCallback, useRef, type ReactNode } from "react";
import ScrollShade, { useScrollEdges } from "./ScrollShade";

/**
 * The sideways-scrolling region around an article table. It is named and takes keyboard focus,
 * like code blocks, and marks itself while columns are hidden: data-more shades the end edge
 * (ScrollShade) while there are more columns to scroll to, and data-before shades the sticky first
 * column's edge once columns have scrolled under it.
 */
export default function TableScroll({ label, children }: { label: string; children: ReactNode }) {
  const region = useRef<HTMLDivElement>(null);
  // The first column stays put, so a link tabbed to in a later column must scroll clear of it.
  const padStart = useCallback((element: HTMLElement) => {
    const first = element.querySelector<HTMLElement>("tr > :first-child");
    element.style.scrollPaddingInlineStart = first ? `${first.offsetWidth}px` : "";
  }, []);
  const edges = useScrollEdges(region, padStart);

  return (
    <div
      data-before={edges.before || undefined}
      data-more={edges.more || undefined}
      className="group/table group/scroll relative my-5 max-w-full rounded-lg border border-kb-line has-[[role=region]:focus-visible]:outline-2 has-[[role=region]:focus-visible]:outline-offset-2 has-[[role=region]:focus-visible]:outline-focus"
    >
      <div ref={region} tabIndex={0} role="region" aria-label={label} className="overflow-x-auto rounded-[inherit] outline-none">
        {children}
      </div>
      <ScrollShade side="end" className="rounded-e-[inherit]" />
    </div>
  );
}
