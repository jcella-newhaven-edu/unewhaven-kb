// One button look for the whole site: HeroUI's pill buttons (fully rounded, HeroUI's own size,
// weight and focus ring), 44px tall on phones and touch screens. Use HeroUI's <Button> for a
// button, and linkButton() for a link that looks like one, which puts the same HeroUI classes
// (buttonVariants, from @heroui/styles so server components can use it too) on a Next <Link> or
// an <a>. Don't add kb-focus to either: HeroUI's .button already draws its focus ring.
import { buttonVariants } from "@heroui/styles";

/** 44px tall on phones and touch screens (HeroUI's buttons are 40px there, 36px from md up). */
const touchHeight = "touch:h-11";

export const buttonStyles = {
  touchHeight,
  // Extra classes for HeroUI's outline Button (the article's end cards, Print, the error pages'
  // second choices): a 1px edge in --kb-control-line, at least 3:1 on white and on the panels in
  // both themes like the admin's row buttons and the fields (HeroUI's --border is 1.5:1), and
  // heading-coloured text. The fill stays HeroUI's, clear with a tint on hover.
  outline: `border-kb-control-line text-kb-heading ${touchHeight}`,
} as const;

type LinkButtonOptions = {
  variant?: "primary" | "secondary" | "outline" | "ghost";
  size?: "sm" | "md" | "lg";
  className?: string;
};

/**
 * HeroUI's button classes for a link: primary (the accent fill), secondary (a grey fill), outline
 * (an edge on the page's background, as buttonStyles.outline) or ghost.
 */
export function linkButton({ variant = "primary", size = "md", className = "" }: LinkButtonOptions = {}) {
  const extra = variant === "outline" ? buttonStyles.outline : touchHeight;
  return buttonVariants({ variant, size, className: `${extra} ${className}`.trim() });
}
