import type { ReactNode } from "react";
import type { JSONContent } from "@tiptap/core";
import { IconChevronDown } from "@heroui/react";
import type { ArticleAudience } from "@/lib/article-audience";
import ArticleBody, { type ArticleHeading } from "./ArticleBody";
import AudienceBadge from "./AudienceBadge";

/**
 * The article's title, its audience label when it isn't for everyone, its summary, then
 * `children`. The label is a paragraph of its own under the title, so it prints and is read after
 * the title, not as part of the H1.
 */
export function ArticleHeader({
  title,
  summary,
  audience,
  children,
}: {
  title: string;
  summary: string;
  audience?: ArticleAudience;
  children?: ReactNode;
}) {
  return (
    <header>
      {/* The weight and tracking of the other page titles, at a smaller size that balances its
          lines, so a long title takes fewer lines on phones. */}
      <h1 className="m-0 text-[clamp(1.625rem,1.1rem+2vw,2.5rem)] leading-[1.12] font-[750] tracking-[-0.045em] text-balance text-kb-heading">
        {title}
      </h1>
      {audience && audience !== "everyone" && (
        <p className="mt-2.5">
          <AudienceBadge audience={audience} size="md" />
        </p>
      )}
      {summary && <p className="mt-3 max-w-[40rem] text-[1.0625rem] leading-[1.55] text-kb-muted">{summary}</p>}
      {children}
    </header>
  );
}

export function ArticleText({ body }: { body: JSONContent }) {
  return (
    // data-article-body: globals.css lays the body out for paper by it.
    <div data-article-body="" className="text-base leading-[1.6] text-foreground [&>:first-child]:mt-[1.5625rem]">
      <ArticleBody body={body} />
    </div>
  );
}

export function OutlineLinks({
  headings,
  onJump,
}: {
  headings: ArticleHeading[];
  onJump?: (id: string) => void;
}) {
  return (
    <ul className="m-0 list-none p-0">
      {headings.map(({ id, title }) => (
        <li key={id}>
          <a
            href={`#${encodeURIComponent(id)}`}
            onClick={onJump ? (event) => {
              event.preventDefault();
              onJump(id);
            } : undefined}
            className="block py-[0.3125rem] text-[0.8125rem] leading-[1.45] wrap-anywhere text-kb-muted hover:text-link hover:underline"
          >
            {title}
          </a>
        </li>
      ))}
    </ul>
  );
}

const outlineHelpLink = "rounded-sm text-[0.8125rem] leading-[1.45] font-[650] text-link wrap-anywhere hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

/**
 * The link under an article's outline to its Help Desk panel. Only for pages that have the panel,
 * with the panel's heading id.
 */
export function OutlineHelpLink({ targetId, className = "" }: { targetId: string; className?: string }) {
  return (
    <a href={`#${encodeURIComponent(targetId)}`} className={`${outlineHelpLink} ${className}`}>
      Contact the Help Desk
    </a>
  );
}

/**
 * The outline as a disclosure, for screens too narrow for the outline column. A native <details>,
 * so it opens with Enter or Space and works before scripts load, with HeroUI's chevron in place of
 * the browser's triangle and a summary at least 44 pixels tall.
 */
export function MobileOutline({
  headings,
  onJump,
  helpTargetId,
  className = "",
}: {
  headings: ArticleHeading[];
  onJump?: (id: string) => void;
  /** The Help Desk panel's heading id, to link to it under the outline. */
  helpTargetId?: string;
  className?: string;
}) {
  return (
    <details className={`group rounded-lg border border-kb-line bg-kb-panel print:hidden ${className}`}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-[inherit] px-[0.8125rem] text-sm font-[650] text-kb-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus [&::-webkit-details-marker]:hidden">
        On this page
        <IconChevronDown aria-hidden="true" className="size-4 flex-none text-kb-muted group-open:rotate-180 motion-safe:transition-transform" />
      </summary>
      <div className="px-[0.8125rem] pb-2.5">
        <OutlineLinks headings={headings} onJump={onJump} />
        {helpTargetId && <OutlineHelpLink targetId={helpTargetId} className="mt-1.5 block border-t border-kb-line pt-2.5 pb-1" />}
      </div>
    </details>
  );
}
