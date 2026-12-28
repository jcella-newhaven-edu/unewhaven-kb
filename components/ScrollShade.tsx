"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

/**
 * Tracks whether a sideways-scrolling row has content hidden off its start (before) or its end
 * (more), so it can show a cue at that edge. Updates on scroll and when the row is resized.
 *
 * It also scrolls the row so a control that gets keyboard focus sits inside the row's scroll
 * padding, clear of the edge cues. Browsers don't always scroll a partly visible control on focus,
 * and never past the padding. The row is scrolled directly, so this never animates or scrolls the
 * page. Focus from a click or tap is left alone: scrolling then would move the control out from
 * under the pointer between press and release, and the click would be lost.
 *
 * onUpdate runs after each check, for a row that also adjusts itself as it scrolls or resizes.
 * Pass the edges to the row's frame as data-before and data-more, for ScrollShade.
 */
export function useScrollEdges(ref: RefObject<HTMLElement | null>, onUpdate?: (element: HTMLElement) => void) {
  const [edges, setEdges] = useState({ before: false, more: false });
  const latestUpdate = useRef(onUpdate);
  useEffect(() => {
    latestUpdate.current = onUpdate;
  });

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    // A pixel of slack, as scrollLeft can be fractional when the page is zoomed. Math.abs, as
    // scrollLeft counts down from 0 in right-to-left text.
    const update = () => {
      const offset = Math.abs(element.scrollLeft);
      const before = offset > 1;
      const more = offset + element.clientWidth < element.scrollWidth - 1;
      setEdges((old) => (old.before === before && old.more === more ? old : { before, more }));
      latestUpdate.current?.(element);
    };
    const reveal = (event: FocusEvent) => {
      if (!(event.target instanceof Element) || element.scrollWidth <= element.clientWidth) return;
      if (!event.target.matches(":focus-visible")) return;
      const style = getComputedStyle(element);
      const row = element.getBoundingClientRect();
      const control = event.target.getBoundingClientRect();
      const start = row.left + (parseFloat(style.scrollPaddingLeft) || 0);
      const end = row.right - (parseFloat(style.scrollPaddingRight) || 0);
      if (control.left < start) element.scrollLeft -= start - control.left;
      else if (control.right > end) element.scrollLeft += control.right - end;
    };
    update();
    element.addEventListener("scroll", update, { passive: true });
    element.addEventListener("focusin", reveal);
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    resize?.observe(element);
    return () => {
      element.removeEventListener("scroll", update);
      element.removeEventListener("focusin", reveal);
      resize?.disconnect();
    };
  }, [ref]);

  return edges;
}

/**
 * The shade at one end of a row that scrolls sideways (an article table, an admin table, the
 * editor's phone toolbar), shown while there is more of the row hidden past that end: a
 * see-through tint (--kb-scroll-shade), so a half-hidden control still shows through it. Put it
 * in a positioned frame with the group/scroll class and the row's edges as data-before and
 * data-more (useScrollEdges). HeroUI's ScrollShadow fades the row's own content instead, which
 * would also fade a sticky first column or a pinned Actions column.
 *
 * offset moves the end shade in from the frame's edge, as for a pinned column that covers it.
 * className adds to the shade's placement, such as bottom-px to stop above a border.
 */
export default function ScrollShade({ side, offset, className = "" }: { side: "start" | "end"; offset?: string; className?: string }) {
  const placement = side === "start"
    ? "start-0 bg-linear-to-r group-data-[before]/scroll:opacity-100 rtl:bg-linear-to-l"
    : "end-0 bg-linear-to-l group-data-[more]/scroll:opacity-100 rtl:bg-linear-to-r";
  return (
    <span
      aria-hidden="true"
      data-scroll-shade={side}
      style={offset ? { insetInlineEnd: offset } : undefined}
      className={`pointer-events-none absolute inset-y-0 w-5 from-(--kb-scroll-shade) to-transparent opacity-0 motion-safe:transition-opacity ${placement} ${className}`}
    />
  );
}
