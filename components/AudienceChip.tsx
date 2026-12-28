import { Chip } from "@heroui/react";
import { AcademicCapIcon, BriefcaseIcon } from "@heroicons/react/16/solid";
import { audienceBadgeText, type ArticleAudience } from "@/lib/article-audience";

// HeroUI's Chip, a static label (a plain <span>, so it can sit inside a link or heading), in the
// site's colours: heading-coloured text on the highlight fill, well above 4.5:1 in both themes
// (tests/control-contrast.test.ts), with a line-coloured outline all the way round. Printing turns
// the fill white and keeps the outline in the print theme's darker line colour.
//
// Each size sets its line height with its font size (text-xs/[1.35]): Chip merges its classes with
// tailwind-merge, which drops a separate leading-* class before a text-* size as a conflict, and
// the chip would then take HeroUI's 20px line height, taller than the rows it sits in.
const sizes = {
  sm: { chip: "gap-1 px-2 py-0.5 text-xs/[1.35]", icon: "size-3" },
  md: { chip: "gap-1.5 px-2.5 py-1 text-[0.8125rem]/[1.35]", icon: "size-3.5" },
};

/**
 * "For students" or "For faculty and staff" by a guide's title, or nothing for a guide for
 * everyone. A label only: every guide stays public. The words carry the meaning, so it never
 * depends on colour, and the icon is decorative.
 *
 * `separated` puts a comma for screen readers and a space before it, for where it follows a title
 * inside the same link or heading, so the name reads "Wi-Fi setup, For students". The space is
 * where a long title wraps, so a wrapped label starts at the line's edge, not indented by a margin.
 */
export default function AudienceChip({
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
  const chip = (
    <Chip
      data-audience={audience}
      variant="secondary"
      className={`max-w-full rounded-full border border-kb-line bg-kb-highlight font-[650] tracking-normal whitespace-nowrap text-kb-heading no-underline ${sizes[size].chip} ${className}`}
    >
      <Icon aria-hidden="true" className={`${sizes[size].icon} flex-none`} />
      {/* The space keeps the words apart from the comma in the accessible name; the flex layout drops it on screen. */}
      <Chip.Label className="px-0">{` ${text}`}</Chip.Label>
    </Chip>
  );
  return separated ? <><span className="sr-only">,</span>{" "}{chip}</> : chip;
}
