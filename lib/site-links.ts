// The public site's own address and description, and every support channel the public pages link
// to. Change them here, not in the pages.
import type { ArticleAudience } from "@/lib/article-audience";

/**
 * The production site's origin. Page metadata, robots.txt and the sitemap use it for absolute
 * URLs on every stack, dev included: dev is internal-only, so search engines never see its copy.
 */
export const SITE_ORIGIN = "https://kb.newhaven.edu";

/** An absolute URL on the production site for a path such as "/topics". "/" is the home page. */
export function siteUrl(path: string) {
  return new URL(path, SITE_ORIGIN).href;
}

/**
 * The University's name, spelled as the header and footer write it (they hard-code it). An
 * article's structured data (lib/structured-data.ts) names it as the publisher, and the share
 * image shows it.
 */
export const UNIVERSITY_NAME = "University of New Haven";

/**
 * The site's name as the header shows it ("University of New Haven" over "Knowledge Base"; the
 * header hard-codes its two lines). Link previews show it as the site a shared page comes from,
 * and the share image shows it.
 */
export const SITE_NAME = `${UNIVERSITY_NAME} Knowledge Base`;

/**
 * The site's description for search results and link previews, and the home page's intro line.
 * Pages with a description of their own, such as articles, use theirs instead.
 */
export const SITE_DESCRIPTION = "Guides for your University account, campus Wi-Fi, printing, and classroom technology.";

/** The service desk portal (KACE) where visitors submit a ticket. KACE can't pre-fill a ticket from a link. */
export const KACE_PORTAL_URL = "https://supportservices.newhaven.edu/";

/**
 * The IT department's support page on newhaven.edu. It lists more IT contacts than the panel
 * does, such as Campus Card and Smart Classrooms.
 */
export const IT_SUPPORT_URL = "https://www.newhaven.edu/about/departments/information-technology/support.php";

/** One team visitors can call or email, written as it should appear on the page. */
export type SupportContact = {
  /** Who the team helps, such as "Faculty and staff". */
  audience: string;
  /**
   * The article audience the team serves, so a guide for that group lists the team first. The same
   * group as `audience`, in the form articles store it.
   */
  serves: Exclude<ArticleAudience, "everyone">;
  /** The team's name. */
  team: string;
  /** The number to dial, written as it should appear. The tel: link dials it. */
  phone: string;
  /** The menu option to choose after dialling, or empty when there is none. */
  phoneOption: string;
  email: string;
  /** Opening hours as one line, written in full words so screen readers read them well. Empty shows no hours. */
  hours: string;
  /** Where to find the team in person, such as a building and room. Leave it out when there's no walk-in desk. */
  location?: string;
};

/**
 * The teams the "Contact the Help Desk" panel and the accessibility statement list, in this order.
 * Copy changes from the IT department; don't guess. The Help Desk has no location because it has
 * no walk-in desk listed.
 */
export const SUPPORT_CONTACTS: readonly SupportContact[] = [
  {
    audience: "Faculty and staff",
    serves: "faculty_staff",
    team: "Help Desk",
    phone: "(203) 932-8324",
    phoneOption: "4",
    email: "help@newhaven.edu",
    hours: "Monday to Friday, 8:30 a.m. to 4:30 p.m.",
  },
  {
    audience: "Students",
    serves: "students",
    team: "Student Technical Support",
    phone: "(203) 932-8324",
    phoneOption: "3",
    email: "studenttechsupport@newhaven.edu",
    hours: "Monday to Friday, 8:30 a.m. to 4:30 p.m.",
    location: "Maxcy Hall, Room 109",
  },
];

/**
 * The contacts in the order a guide for `audience` lists them: the team that serves that group
 * first, then the others in their usual order. A guide for everyone keeps SUPPORT_CONTACTS' order.
 */
export function supportContactsFor(
  audience: ArticleAudience | undefined,
  contacts: readonly SupportContact[] = SUPPORT_CONTACTS,
): readonly SupportContact[] {
  if (!audience || audience === "everyone") return contacts;
  return [...contacts.filter((contact) => contact.serves === audience), ...contacts.filter((contact) => contact.serves !== audience)];
}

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
