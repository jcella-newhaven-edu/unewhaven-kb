// Every support channel the public pages link to. Change them here, not in the pages.

/** The service desk portal (KACE) where visitors submit a ticket. KACE can't pre-fill a ticket from a link. */
export const KACE_PORTAL_URL = "https://supportservices.newhaven.edu/";

/** The IT department's support page on newhaven.edu, with its contact details. */
export const IT_SUPPORT_URL = "https://www.newhaven.edu/about/departments/information-technology/support.php";

/**
 * Help Desk phone number, written as it should appear on the page. Empty shows no phone line.
 * Copy it from the IT support page; don't guess.
 */
export const SUPPORT_PHONE = "";

/** Help Desk hours as one line of text, written as it should appear on the page. Empty shows no hours. */
export const SUPPORT_HOURS = "";

/** A tel: link for a displayed phone number, or undefined when it has no digits. */
export function telHref(phone: string) {
  const digits = phone.replace(/[^\d+]/g, "");
  return /\d/.test(digits) ? `tel:${digits}` : undefined;
}
