import { ArrowUpRightIcon } from "@heroicons/react/20/solid";

/**
 * The arrow after a link that leaves the site (the Help Desk, the ticket portal, GitHub), the same
 * everywhere: Heroicons' 20px solid arrow, drawn for small sizes, at 14px beside 14px to 16px text.
 * Hidden from screen readers; the link's text says where it goes.
 */
export default function ExternalLinkIcon({ className = "" }: { className?: string }) {
  return <ArrowUpRightIcon aria-hidden="true" data-external-link-icon="" className={`size-3.5 flex-none ${className}`} />;
}
