"use client";

import { use, useEffect, useEffectEvent, useRef, type ComponentProps, type ReactNode, type RefObject } from "react";
import { Tooltip } from "@heroui/react";
import { TooltipContext, TooltipTriggerStateContext } from "react-aria-components/Tooltip";

// How long the page must be still before a tooltip closed by its scrolling opens again.
const scrollSettleMs = 100;

// When the page, or any scrolling box, last scrolled. One listener for every tooltip, added the
// first time one mounts. Capture, since a scroll of a box around the trigger closes the tooltip too.
let lastScroll = -Infinity;
let watchingScrolls = false;

function watchScrolls() {
  if (watchingScrolls) return;
  watchingScrolls = true;
  window.addEventListener("scroll", () => {
    lastScroll = performance.now();
  }, { capture: true, passive: true });
}

/**
 * Opens a tooltip again after a scroll closed it while its trigger kept keyboard focus. React Aria
 * closes a tooltip whenever the page or a box around the trigger scrolls, including the scroll that
 * brings a control reached with Tab into view (or a sticky toolbar or rail that scrolls on its own),
 * which would leave a keyboard user looking at a bare icon. So when a close came with a scroll, and
 * once the page is still the trigger still has keyboard focus and wasn't pressed, it opens again.
 * Escape, a press or a key on the trigger, leaving it, and a pointer hover's scroll close it as
 * before. Render it inside a Tooltip, beside the trigger.
 */
function useTooltipThroughScroll(isDisabled: boolean) {
  const state = use(TooltipTriggerStateContext);
  // The trigger, as the Tooltip positions itself against it.
  const triggerRef = (use(TooltipContext) as { triggerRef?: RefObject<Element | null> } | null)?.triggerRef;
  const isOpen = state?.isOpen ?? false;
  const wasOpen = useRef(false);
  const pressed = useRef(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    watchScrolls();
    return () => window.clearTimeout(timer.current);
  }, []);

  // A press, or any key, on the trigger closes the tooltip (React Aria), so it stays closed. Added
  // again after each render, in case the trigger element changed.
  useEffect(() => {
    const trigger = triggerRef?.current;
    if (!trigger) return;
    const onPress = () => {
      pressed.current = true;
    };
    trigger.addEventListener("pointerdown", onPress, true);
    trigger.addEventListener("keydown", onPress, true);
    return () => {
      trigger.removeEventListener("pointerdown", onPress, true);
      trigger.removeEventListener("keydown", onPress, true);
    };
  });

  const reopenIfScrolled = useEffectEvent((closedAt: number) => {
    const trigger = triggerRef?.current;
    // Only a close that came with a scroll: Escape and leaving close it without one.
    const closedByScroll = lastScroll >= closedAt - scrollSettleMs;
    const keyboardFocused = !!trigger && document.activeElement === trigger && trigger.matches("[data-focus-visible], :focus-visible");
    if (state && !state.isOpen && closedByScroll && !isDisabled && !pressed.current && keyboardFocused) state.open(true);
  });

  useEffect(() => {
    window.clearTimeout(timer.current);
    if (isOpen) {
      wasOpen.current = true;
      pressed.current = false;
      return;
    }
    if (!wasOpen.current) return;
    wasOpen.current = false;
    const closedAt = performance.now();
    // Wait for the page to be still, so the tooltip opens where the trigger ends up.
    const settle = () => {
      if (performance.now() - lastScroll < scrollSettleMs) timer.current = window.setTimeout(settle, scrollSettleMs);
      else reopenIfScrolled(closedAt);
    };
    timer.current = window.setTimeout(settle, scrollSettleMs);
  }, [isOpen]);
}

/** useTooltipThroughScroll as an element, for a Tooltip with more than a name, such as the version line's. */
export function ReopenAfterScroll({ isDisabled = false }: { isDisabled?: boolean }) {
  useTooltipThroughScroll(isDisabled);
  return null;
}

type IconTooltipProps = {
  /** The name shown. The trigger keeps its own accessible name, which can say more. */
  label: string;
  /** One focusable control: a HeroUI or React Aria Button, ToggleButton or Link, or a Focusable. */
  children: ReactNode;
  placement?: ComponentProps<typeof Tooltip.Content>["placement"];
  isDisabled?: boolean;
};

/**
 * Shows an icon-only control's name on hover and keyboard focus, as every admin icon button does,
 * and keeps it showing through the scroll that brings a control reached with Tab into view.
 */
export function IconTooltip({ label, children, placement, isDisabled = false }: IconTooltipProps) {
  return (
    <Tooltip delay={300} isDisabled={isDisabled}>
      {children}
      <ReopenAfterScroll isDisabled={isDisabled} />
      <Tooltip.Content placement={placement}>{label}</Tooltip.Content>
    </Tooltip>
  );
}
