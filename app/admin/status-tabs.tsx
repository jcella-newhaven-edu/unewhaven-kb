"use client";

import { useRef } from "react";
import Link from "next/link";
import BoldSafeLabel from "@/components/BoldSafeLabel";
import ScrollShade, { useScrollEdges } from "@/components/ScrollShade";
import { adminStyles } from "./admin-styles";

export type StatusTab = { value: string; label: string; count: number; href: string; current: boolean };

/**
 * The Articles list's status tabs: links in a "Publication status" navigation, each with how many
 * articles it would show. The current one is aria-current="true", not "page": the admin menu's
 * Articles link is the current page, and the tabs only filter it. One row at every width: on a
 * phone it scrolls sideways, shaded at the end that has more (ScrollShade), so the list isn't
 * pushed down by a second row of tabs.
 */
export default function StatusTabs({ tabs }: { tabs: readonly StatusTab[] }) {
  const row = useRef<HTMLDivElement>(null);
  const edges = useScrollEdges(row);
  return (
    <nav
      aria-label="Publication status"
      data-before={edges.before || undefined}
      data-more={edges.more || undefined}
      className="group/scroll relative min-w-0 max-w-full overflow-hidden rounded-xl border border-kb-line bg-kb-panel"
    >
      <div ref={row} className="flex gap-1 overflow-x-auto overscroll-x-contain scroll-px-6 p-1 scrollbar-thin">
        {tabs.map(({ value, label, count, href, current }) => (
          <Link key={value} href={href} aria-current={current ? "true" : undefined} prefetch={false} className={`${adminStyles.tab} max-sm:px-2`}>
            <BoldSafeLabel bold={current}>{label}</BoldSafeLabel>
            <span className="min-w-5 text-end text-xs text-kb-muted max-sm:min-w-0">{count}</span>
          </Link>
        ))}
      </div>
      <ScrollShade side="start" className="rounded-s-xl" />
      <ScrollShade side="end" className="rounded-e-xl" />
    </nav>
  );
}
