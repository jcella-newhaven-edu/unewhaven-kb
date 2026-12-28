// Who an article is written for. Every guide stays public: the audience is only a label that tells
// readers a guide is meant for students or for faculty and staff, sorts the Help Desk contacts and
// lets readers narrow a list. It is never access control. No server imports, so the public pages,
// the editor and the database code can all use it.

/** The values articles.audience allows. db/schema.sql has the same list. */
export const articleAudiences = ["everyone", "students", "faculty_staff"] as const;
export type ArticleAudience = (typeof articleAudiences)[number];

/** New articles, templates and imports without the field are for everyone. */
export const defaultArticleAudience: ArticleAudience = "everyone";

export function isArticleAudience(value: unknown): value is ArticleAudience {
  return typeof value === "string" && (articleAudiences as readonly string[]).includes(value);
}

/** The editor's choices. */
export const audienceChoices: readonly { value: ArticleAudience; label: string }[] = [
  { value: "everyone", label: "Everyone" },
  { value: "students", label: "Students only" },
  { value: "faculty_staff", label: "Faculty and staff only" },
];

/** The audience as the publication review, revision history and Activity name it. */
export function audienceName(audience: ArticleAudience) {
  return audience === "students" ? "Students" : audience === "faculty_staff" ? "Faculty and staff" : "Everyone";
}

/** The label readers see by a guide's title, or null for a guide for everyone, which shows none. */
export function audienceBadgeText(audience: ArticleAudience | undefined): string | null {
  if (audience === "students") return "For students";
  if (audience === "faculty_staff") return "For faculty and staff";
  return null;
}

// The Audience filter on Search and All guides ---------------------------------------------------

/**
 * The filter's choices as the address carries them, in ?audience=. "all" is the default and is
 * left out of the address.
 */
export const audienceFilters = [
  { value: "all", label: "All" },
  { value: "students", label: "Students" },
  { value: "faculty-staff", label: "Faculty and staff" },
] as const;
export type AudienceFilter = (typeof audienceFilters)[number]["value"];

/** The filter a query parameter names; anything else, or none, is "all". */
export function parseAudienceFilter(raw: string | string[] | null | undefined): AudienceFilter {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return audienceFilters.find((filter) => filter.value === value)?.value ?? "all";
}

/**
 * The filter a query parameter names, or null when it names none or one this doesn't know. Search
 * uses it to tell a chosen filter, ?audience=all included, from none: with none, a search for
 * "student" lists the guides for students first (lib/search-audience.ts).
 */
export function parseChosenAudienceFilter(raw: string | string[] | null | undefined): AudienceFilter | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return audienceFilters.find((filter) => filter.value === value)?.value ?? null;
}

/**
 * The audiences a filter shows: guides for everyone plus the chosen group's, so choosing Students
 * hides only the guides for faculty and staff, and the other way round. Null for "all".
 */
export function audiencesForFilter(filter: AudienceFilter): ArticleAudience[] | null {
  if (filter === "students") return ["everyone", "students"];
  if (filter === "faculty-staff") return ["everyone", "faculty_staff"];
  return null;
}

/** Whether a guide with this audience is listed under the filter. */
export function matchesAudienceFilter(audience: ArticleAudience | undefined, filter: AudienceFilter) {
  const shown = audiencesForFilter(filter);
  return !shown || shown.includes(audience ?? defaultArticleAudience);
}

/** "for students" or "for faculty and staff", for headings and counts; "" for "all". */
export function audienceFilterPhrase(filter: AudienceFilter) {
  return filter === "students" ? "for students" : filter === "faculty-staff" ? "for faculty and staff" : "";
}
