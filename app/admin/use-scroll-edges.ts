"use client";

import { useEffect, useState, type RefObject } from "react";

/**
 * Tracks whether a sideways-scrolling row has content hidden off its start (before) or its end
 * (more), so it can show a cue at that edge. Updates on scroll and when the row is resized.
 *
 * It also scrolls the row so a control that gets keyboard focus sits inside the row's scroll
 * padding, clear of the edge cues. Browsers don't always scroll a partly visible control on focus,
 * and never past the padding. The row is scrolled directly, so this never animates or scrolls the
 * page. Focus from a click or tap is left alone: scrolling then would move the control out from
 * under the pointer between press and release, and the click would be lost.
 */
export function useScrollEdges(ref: RefObject<HTMLElement | null>) {
  const [edges, setEdges] = useState({ before: false, more: false });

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
