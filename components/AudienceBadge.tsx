import { AcademicCapIcon, BriefcaseIcon } from "@heroicons/react/16/solid";
import { audienceBadgeText, type ArticleAudience } from "@/lib/article-audience";

/**
 * "For students" or "For faculty and staff" by a guide's title, or nothing for a guide for
 * everyone. A label only: every guide stays public. The words carry the meaning, so it never
 * depends on colour, and the icon is decorative. Heading-coloured text on the highlight surface is
 * well above 4.5:1 in both themes (tests/control-contrast.test.ts), and printing keeps it, with
 * the print theme's darker edge.
 *
 * `separated` puts a comma for screen readers and a space before it, for where it follows a title
 * inside the same link or heading, so the name reads "Wi-Fi setup, For students". The space is
 * where a long title wraps, so a wrapped label starts at the line's edge, not indented by a margin.
 */
export default function AudienceBadge({
  audience,
  size = "sm",
  separated = false,
  className = "",
}: {
  audience: ArticleAudience | undefined;
  /** "md" under an article's title, "sm" in lists. */
  size?: "sm" | "md";
  separated?: boolean;
  className?: string;
}) {
  const text = audienceBadgeText(audience);
  if (!text) return null;
  const Icon = audience === "students" ? AcademicCapIcon : BriefcaseIcon;
  const sizes = size === "md"
    ? "gap-1.5 px-2.5 py-1 text-[0.8125rem]"
    : "gap-1 px-2 py-0.5 text-xs";
  const badge = (
    <span
      data-audience={audience}
      className={`inline-flex max-w-full items-center rounded-full border border-kb-line bg-kb-highlight leading-[1.35] font-[650] tracking-normal whitespace-nowrap text-kb-heading no-underline ${sizes} ${className}`}
    >
      <Icon aria-hidden="true" className={size === "md" ? "size-3.5 flex-none" : "size-3 flex-none"} />
      {/* The space keeps the words apart from the comma in the accessible name; the flex layout drops it on screen. */}
      {` ${text}`}
    </span>
  );
  return separated ? <><span className="sr-only">,</span>{" "}{badge}</> : badge;
}
