import { ArrowUpRightIcon } from "@heroicons/react/20/solid";
import { ArrowUpRightIcon as ArrowUpRightOutlineIcon } from "@heroicons/react/24/outline";
import { IT_SUPPORT_URL, KACE_PORTAL_URL, SUPPORT_HOURS, SUPPORT_PHONE, telHref } from "@/lib/site-links";
import CopyPageLink from "./CopyPageLink";
import { endCard, endCardHeading } from "./end-card-styles";

const linkFocus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
// The home page's band uses the home page's focus ring, a little heavier than the panel's.
const bandFocus = "focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-focus";

/** The heading and first line of the Help Desk panel and of the home page's band, so they match. */
export const HELP_DESK_HEADING = "Contact the Help Desk";
export const HELP_DESK_INTRO = "Can’t find an answer in the guides? Submit a ticket.";

/**
 * "Contact the Help Desk", with the ways to reach it. Static (no database), so it can
 * render in cached and prerendered pages and in the search dialog. The phone and hours lines
 * appear only once SUPPORT_PHONE and SUPPORT_HOURS in lib/site-links.ts are filled in.
 */
export default function NeedMoreHelp({
  headingId = "need-more-help-heading",
  headingLevel = 2,
  showCopyLink = true,
  phone = SUPPORT_PHONE,
  hours = SUPPORT_HOURS,
  className = "",
}: {
  /** Must be unique on the page; the search dialog passes its own. */
  headingId?: string;
  headingLevel?: 2 | 3;
  /** Off where the current page isn't what the visitor needs help with, such as the search dialog. */
  showCopyLink?: boolean;
  phone?: string;
  hours?: string;
  className?: string;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const phoneText = phone.trim();
  const hoursText = hours.trim();
  const phoneLink = telHref(phoneText);

  return (
    <section
      aria-labelledby={headingId}
      className={`${endCard} text-start ${className}`}
    >
      <Heading id={headingId} className={endCardHeading}>
        {HELP_DESK_HEADING}
      </Heading>
      <p className="mt-1.5 max-w-[60ch]">
        {HELP_DESK_INTRO}
        {showCopyLink && " Copy the link to this page first and paste it into the ticket, so they know which page you were on."}
      </p>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
        <li>
          <a href={KACE_PORTAL_URL} className={`inline-flex items-center gap-1 rounded-sm font-[650] text-link underline underline-offset-4 ${linkFocus}`}>
            Submit a ticket <ArrowUpRightIcon aria-hidden="true" className="size-3.5 flex-none" />
          </a>
        </li>
        <li>
          <a href={IT_SUPPORT_URL} className={`inline-flex items-center gap-1 rounded-sm font-[650] text-link underline underline-offset-4 ${linkFocus}`}>
            Help Desk contact information <ArrowUpRightIcon aria-hidden="true" className="size-3.5 flex-none" />
          </a>
        </li>
      </ul>
      {(phoneText || hoursText) && (
        <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
          {phoneText && (
            <>
              <dt className="font-[650] text-kb-heading">Phone</dt>
              <dd>
                {phoneLink
                  ? <a href={phoneLink} className={`rounded-sm text-link underline underline-offset-4 ${linkFocus}`}>{phoneText}</a>
                  : phoneText}
              </dd>
            </>
          )}
          {hoursText && (
            <>
              <dt className="font-[650] text-kb-heading">Hours</dt>
              <dd>{hoursText}</dd>
            </>
          )}
        </dl>
      )}
      {showCopyLink && <CopyPageLink />}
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
