import { SUPPORT_CONTACTS, phoneText, telHref, type SupportContact } from "@/lib/site-links";

const linkFocus = "kb-focus";
// 44px tall on phones and touch screens, like the other small links on the site.
const touchRow = "max-tablet:min-h-11 pointer-coarse:min-h-11";
export const contactLink =
  `inline-flex items-center rounded-sm font-bold text-link underline underline-offset-4 ${touchRow} ${linkFocus}`;

/**
 * An email address that may wrap after the @ when its column is narrow, instead of overflowing.
 * The <wbr> adds a space to the link's name in Chrome, so the link names itself with aria-label.
 */
function EmailText({ email }: { email: string }) {
  const at = email.indexOf("@");
  if (at < 0) return <>{email}</>;
  return <span className="wrap-anywhere">{email.slice(0, at + 1)}<wbr />{email.slice(at + 1)}</span>;
}

/**
 * The teams to call or email, from SUPPORT_CONTACTS in lib/site-links.ts: a heading per team,
 * naming who it helps, then its phone, email, hours and location as a description list. Static, so it
 * renders in cached pages and in the search dialog. Sizes are relative to the surrounding text.
 * Two columns when there's room for two 24em columns, so in the 14px panel on a wide article but
 * not in the 16px text of the accessibility statement, where the hours and addresses would wrap.
 *
 * Each link's name is its visible text followed by the team, such as "(203) 932-8324, option 4,
 * Help Desk", so it still makes sense in a screen reader's list of links. On phones and touch
 * screens every row is 44px tall, so the rows stay evenly spaced, and the teams sit further apart
 * than the rows.
 */
export default function SupportContacts({
  headingLevel,
  contacts = SUPPORT_CONTACTS,
  className = "",
}: {
  /** One below the heading of the section it sits in. */
  headingLevel: 3 | 4;
  contacts?: readonly SupportContact[];
  className?: string;
}) {
  const Heading = headingLevel === 3 ? "h3" : "h4";
  return (
    <div className={className}>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,24em),1fr))] gap-x-8 gap-y-4 max-tablet:gap-y-7 pointer-coarse:gap-y-7">
        {contacts.map((contact) => {
          const phone = phoneText(contact);
          const tel = telHref(contact.phone);
          const hours = contact.hours.trim();
          const location = contact.location?.trim();
          return (
            <div key={`${contact.audience} ${contact.team}`} className="min-w-0">
              <Heading className="leading-[1.3] text-kb-heading">
                <span className="block text-[0.9286em] font-semibold text-kb-muted">{contact.audience}</span>
                <span className="sr-only">: </span>
                <span className="block text-[1.0714em] font-bold tracking-[-0.01em]">{contact.team}</span>
              </Heading>
              {/* One label column width for every team, the width of its longest label, "Location",
                  in ems so it follows the text size, so the details of stacked teams line up. */}
              <dl className="mt-1.5 grid grid-cols-[4.5em_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1 max-tablet:gap-y-0 pointer-coarse:gap-y-0">
                <dt>Phone</dt>
                <dd className="min-w-0">
                  {tel
                    ? <a href={tel} aria-label={`${phone}, ${contact.team}`} className={contactLink}>{phone}</a>
                    : phone}
                </dd>
                <dt>Email</dt>
                <dd className="min-w-0">
                  <a href={`mailto:${contact.email}`} aria-label={`${contact.email}, ${contact.team}`} className={contactLink}>
                    <EmailText email={contact.email} />
                  </a>
                </dd>
                {hours && (
                  <>
                    <dt>Hours</dt>
                    <dd className={`flex min-w-0 items-center text-kb-heading ${touchRow}`}>{hours}</dd>
                  </>
                )}
                {location && (
                  <>
                    <dt>Location</dt>
                    <dd className={`flex min-w-0 items-center text-kb-heading ${touchRow}`}>{location}</dd>
                  </>
                )}
              </dl>
            </div>
          );
        })}
      </div>
    </div>
  );
}
