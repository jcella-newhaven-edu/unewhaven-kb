"use client";

import { useId, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { ChevronDownIcon } from "@heroicons/react/16/solid";
import { Bars3Icon } from "@heroicons/react/24/outline";

/**
 * The admin menu's frame. From 64rem it's the column to the left of the page, and its links
 * (children) stay in view while the page scrolls. Narrower than that it's one Menu button above
 * the page, naming the current page, that opens the same links under it. The button is a
 * disclosure: Escape closes it and puts focus back on the button, and following a link closes it.
 */
export function AdminMenu({ current, children }: { current: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== "Escape" || !open) return;
    event.preventDefault();
    setOpen(false);
    button.current?.focus();
  }

  function onClick(event: MouseEvent) {
    if (event.target instanceof Element && event.target.closest("a")) setOpen(false);
  }

  return (
    <div
      data-admin-menu=""
      onKeyDown={onKeyDown}
      className="mb-5 rounded-xl border border-kb-line bg-kb-panel min-[64rem]:mb-0 min-[64rem]:rounded-none min-[64rem]:border-0 min-[64rem]:bg-transparent"
    >
      {/* Sticky under the site header, scrolling on its own if the window is too short for it. */}
      <div className="min-[64rem]:sticky min-[64rem]:top-[calc(var(--kb-header-height)+1.75rem)] min-[64rem]:-m-1 min-[64rem]:max-h-[calc(100dvh-var(--kb-header-height)-3rem)] min-[64rem]:overflow-y-auto min-[64rem]:overscroll-contain min-[64rem]:p-1 min-[64rem]:scrollbar-thin">
        <button
          ref={button}
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((shown) => !shown)}
          className="group flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-xl px-3 text-start focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus min-[64rem]:hidden"
        >
          <Bars3Icon aria-hidden="true" className="size-5 shrink-0 text-kb-muted" />
          <span className="text-sm font-semibold text-kb-muted">Menu</span>
          <span aria-hidden="true" className="h-5 w-px shrink-0 bg-kb-line" />
          <span className="flex min-w-0 items-center gap-2 text-sm font-bold text-kb-heading">
            {current}
          </span>
          <ChevronDownIcon aria-hidden="true" className="ms-auto size-5 shrink-0 text-kb-muted group-aria-expanded:rotate-180 motion-safe:transition-transform" />
        </button>
        <div
          id={panelId}
          onClick={onClick}
          className={`grid gap-4 border-t border-kb-line px-1.5 pt-4 pb-3 min-[64rem]:gap-6 min-[64rem]:border-0 min-[64rem]:p-0 ${open ? "" : "max-[64rem]:hidden"}`}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
