// Every support channel the public pages link to. Change them here, not in the pages.

/** The service desk portal (KACE) where visitors submit a ticket. KACE can't pre-fill a ticket from a link. */
export const KACE_PORTAL_URL = "https://supportservices.newhaven.edu/";

/**
 * The IT department's support page on newhaven.edu. It lists more IT contacts than the panel
 * does, such as Campus Card and Smart Classrooms, and where Student Technical Support is.
 */
export const IT_SUPPORT_URL = "https://www.newhaven.edu/about/departments/information-technology/support.php";

/** One team visitors can call or email, written as it should appear on the page. */
export type SupportContact = {
  /** Who the team helps, such as "Faculty and staff". */
  audience: string;
  /** The team's name. */
  team: string;
  /** The number to dial, written as it should appear. The tel: link dials it. */
  phone: string;
  /** The menu option to choose after dialling, or empty when there is none. */
  phoneOption: string;
  email: string;
  /** Opening hours as one line, written in full words so screen readers read them well. Empty shows no hours. */
  hours: string;
};

/**
 * The teams the "Contact the Help Desk" panel and the accessibility statement list, in this order.
 * Copy changes from the IT department; don't guess. Student Technical Support has no hours here
 * because none were given for it.
 */
export const SUPPORT_CONTACTS: readonly SupportContact[] = [
  {
    audience: "Faculty and staff",
    team: "Help Desk",
    phone: "(203) 932-8324",
    phoneOption: "4",
    email: "help@newhaven.edu",
    hours: "Monday to Friday, 8:30 a.m. to 4:30 p.m.",
  },
  {
    audience: "Students",
    team: "Student Technical Support",
    phone: "(203) 932-8324",
    phoneOption: "3",
    email: "studenttechsupport@newhaven.edu",
    hours: "",
  },
];

/**
 * The phone line as shown, with its option, such as "(203) 932-8324, option 4". A no-break space
 * keeps "option" and its number together when the line wraps.
 */
export function phoneText({ phone, phoneOption }: Pick<SupportContact, "phone" | "phoneOption">) {
  const option = phoneOption.trim();
  return option ? `${phone.trim()}, option\u00a0${option}` : phone.trim();
}

/**
 * A tel: link for a displayed phone number, or undefined when it has no digits. A 10-digit
 * number is a North American one, so it gets +1 and dials from a phone set to any country.
 */
export function telHref(phone: string) {
  const digits = phone.replace(/[^\d+]/g, "");
  if (!/\d/.test(digits)) return undefined;
  return /^\d{10}$/.test(digits) ? `tel:+1${digits}` : `tel:${digits}`;
}
