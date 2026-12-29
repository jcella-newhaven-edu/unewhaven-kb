"use client";

import { useRef, type ReactNode } from "react";
import { articleProse } from "./article-prose";
import ScrollShade, { useScrollEdges } from "./ScrollShade";

/**
 * An article's code block. Long lines scroll sideways, so the block is a named region that takes
 * keyboard focus to scroll with the arrow keys, and either end is shaded while part of a line is
 * hidden past it (ScrollShade), as an article table's end is, so a reader can tell a command goes
 * on before copying half of it.
 */
export default function CodeScroll({ label, children }: { label: string; children: ReactNode }) {
  const block = useRef<HTMLPreElement>(null);
  const edges = useScrollEdges(block);

  return (
    <div data-before={edges.before || undefined} data-more={edges.more || undefined} className={`group/scroll relative ${articleProse.codeBlockSpacing}`}>
      <pre
        ref={block}
        tabIndex={0}
        role="region"
        aria-label={label}
        className={`${articleProse.codeBlock} kb-focus`}
      >
        <code>{children}</code>
      </pre>
      <ScrollShade side="start" className="rounded-s-lg" />
      <ScrollShade side="end" className="rounded-e-lg" />
    </div>
  );
}
