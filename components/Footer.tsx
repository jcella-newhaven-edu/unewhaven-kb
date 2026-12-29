import Link from "next/link";
import { IT_SUPPORT_URL } from "@/lib/site-links";
import ExternalLinkIcon from "./ExternalLinkIcon";

// 44px tall on phones and narrow tablets, where the links are a grid of their own, and on touch
// screens of any width.
const footerLink = "inline-flex items-center gap-1 rounded-sm underline-offset-4 hover:underline max-md:min-h-11 touch:min-h-11 kb-focus";

/**
 * One row on wider screens: the office on the left, the links on the right. Below 48rem it stacks:
 * the office on two lines (University of New Haven, then Office of Information Technology), then
 * the links in two columns of 44px rows, so no name breaks across lines and no link sits alone.
 */
export default function Footer() {
  return (
    <footer className="border-t border-kb-line bg-kb-panel/55 text-sm text-kb-muted print:hidden">
      <div className="kb-shell flex min-h-17 flex-wrap items-center justify-between gap-x-5 gap-y-2 py-4 max-md:flex-col max-md:items-stretch max-md:gap-y-3">
        <p>
          <span className="max-md:block">University of New Haven</span>{" "}
          <span aria-hidden="true" className="px-1 max-md:hidden">/</span>{" "}
          <span className="max-md:block">Office of Information Technology</span>
        </p>
        <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-x-5 gap-y-2 max-md:grid max-md:grid-cols-2 max-md:gap-x-4 max-md:gap-y-0">
          <a href={IT_SUPPORT_URL} className={`${footerLink} font-semibold text-kb-heading`}>
            Help Desk <ExternalLinkIcon />
          </a>
          <Link href="/getting-started" className={`${footerLink} text-kb-muted`}>
            Getting started
          </Link>
          <Link href="/accessibility" className={`${footerLink} text-kb-muted`}>
            Accessibility
          </Link>
          <Link href="/admin" prefetch={false} className={`${footerLink} text-kb-muted`}>
            Administration
          </Link>
        </nav>
      </div>
    </footer>
  );
}
