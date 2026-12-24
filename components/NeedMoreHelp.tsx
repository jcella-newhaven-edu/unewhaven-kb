import { ArrowUpRightIcon } from "@heroicons/react/20/solid";
import { IT_SUPPORT_URL, KACE_PORTAL_URL, SUPPORT_HOURS, SUPPORT_PHONE, telHref } from "@/lib/site-links";
import CopyPageLink from "./CopyPageLink";

const linkFocus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

/**
 * "Still need help?" with the ways to reach the Help Desk. Static (no database), so it can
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
      className={`rounded-[0.875rem] border border-kb-line bg-kb-panel px-5 py-4.5 text-start text-sm leading-[1.5] text-kb-muted max-[33.125rem]:p-3.5 ${className}`}
    >
      <Heading id={headingId} className="text-lg leading-[1.18] font-[720] tracking-[-0.045em] text-kb-heading">
        Still need help?
      </Heading>
      <p className="mt-1.5 max-w-[60ch]">
        Submit a ticket to the Help Desk.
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
            IT Support contact information <ArrowUpRightIcon aria-hidden="true" className="size-3.5 flex-none" />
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
