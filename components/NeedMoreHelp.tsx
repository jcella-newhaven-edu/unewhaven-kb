import { ArrowUpRightIcon } from "@heroicons/react/20/solid";
import { ArrowUpRightIcon as ArrowUpRightOutlineIcon } from "@heroicons/react/24/outline";
import type { ArticleAudience } from "@/lib/article-audience";
import { IT_SUPPORT_URL, KACE_PORTAL_URL, supportContactsFor } from "@/lib/site-links";
import CopyPageLink from "./CopyPageLink";
import SupportContacts, { contactLink } from "./SupportContacts";
import { endCard, endCardHeading } from "./end-card-styles";

// The home page's band uses the home page's focus ring, a little heavier than the panel's.
const bandFocus = "focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-focus";

/** The heading and first line of the Help Desk panel and of the home page's band, so they match. */
const HELP_DESK_HEADING = "Contact the Help Desk";
const HELP_DESK_INTRO = "Can’t find an answer in the guides? Submit a ticket.";

/**
 * "Contact the Help Desk": a ticket first, then the teams to call or email from SUPPORT_CONTACTS
 * in lib/site-links.ts, then the IT support page, which lists the other IT teams. Static (no
 * database), so it can render in cached and prerendered pages and in the search dialog.
 *
 * A printed article keeps the panel, tighter and without the copy button, since a guide on paper
 * is often used away from a screen, where the phone numbers and email addresses are the way to
 * get help. The links' addresses print after them (globals.css).
 *
 * On a guide for students, Student Technical Support comes first; on one for faculty and staff, the
 * Help Desk. Everywhere else the teams keep their usual order.
 */
export default function NeedMoreHelp({
  headingId = "need-more-help-heading",
  headingLevel = 2,
  showCopyLink = true,
  audience,
  className = "",
}: {
  /** Must be unique on the page; the search dialog passes its own. */
  headingId?: string;
  headingLevel?: 2 | 3;
  /** Off where the current page isn't what the visitor needs help with, such as the search dialog. */
  showCopyLink?: boolean;
  /** The audience of the guide the panel ends, which decides which team is listed first. */
  audience?: ArticleAudience;
  className?: string;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";

  return (
    <section
      aria-labelledby={headingId}
      className={`${endCard} text-start print:break-inside-avoid print:px-4 print:py-3 ${className}`}
    >
      <Heading id={headingId} className={endCardHeading}>
        {HELP_DESK_HEADING}
      </Heading>
      <p className="mt-1.5 max-w-[60ch]">
        {HELP_DESK_INTRO}
        {/* Not on paper, where there's no link to copy; the printed page ends with its address. */}
        {showCopyLink && <span className="print:hidden"> Copy the link to this page first and paste it into the ticket, so they know which page you were on.</span>}
      </p>
      <p className="mt-2.5">
        <a href={KACE_PORTAL_URL} className={`${contactLink} gap-1`}>
          Submit a ticket <ArrowUpRightIcon aria-hidden="true" className="size-3.5 flex-none" />
        </a>
      </p>
      {showCopyLink && <CopyPageLink />}
      <SupportContacts
        headingLevel={headingLevel === 2 ? 3 : 4}
        contacts={supportContactsFor(audience)}
        className="mt-4 border-t border-kb-line pt-4"
      />
      <p className="mt-3.5 max-[49.375rem]:mt-5 pointer-coarse:mt-5">
        <a href={IT_SUPPORT_URL} className={`${contactLink} gap-1`}>
          All IT support contacts <ArrowUpRightIcon aria-hidden="true" className="size-3.5 flex-none" />
        </a>
      </p>
    </section>
  );
}

/**
 * The home page's version: a simple band with the panel's heading and first line and one button,
 * without the contact details or copy button, since the home page isn't what a visitor needs
 * help with.
 */
export function HelpDeskBand() {
  return (
    <section
      className="mt-8 flex items-center justify-between gap-4 rounded-[0.875rem] border [border-color:color-mix(in_srgb,var(--kb-line),var(--color-unh-secondary)_18%)] [background-color:color-mix(in_srgb,var(--background),var(--color-unh-secondary)_8%)] px-5.5 py-4.5 max-sm:flex-col max-sm:items-stretch max-sm:gap-3 max-sm:p-3.75"
      aria-labelledby="help-heading"
    >
      <div>
        <h2 id="help-heading" className="text-lg leading-[1.18] font-[720] tracking-[-0.045em] text-kb-heading">
          {HELP_DESK_HEADING}
        </h2>
        <p className="mt-1 text-sm leading-[1.45] text-kb-muted">{HELP_DESK_INTRO}</p>
      </div>
      <a
        className={`inline-flex min-h-11 flex-none items-center justify-center gap-1.5 rounded-[0.625rem] border border-kb-line bg-background px-3.5 text-sm font-[650] whitespace-nowrap text-kb-heading hover:border-link hover:bg-kb-hover ${bandFocus}`}
        href={KACE_PORTAL_URL}
      >
        Submit a ticket <ArrowUpRightOutlineIcon aria-hidden="true" className="size-4 flex-none" />
      </a>
    </section>
  );
}
