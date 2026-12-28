// Getting started groups: the limits, addresses and form checks shared by the public pages, the
// admin form and its server actions. It must stay free of server-only imports.

import { isArticleSlug } from "@/lib/admin/validation";

export const GETTING_STARTED_TITLE_MAX = 120;
export const GETTING_STARTED_SLUG_MAX = 96;
export const GETTING_STARTED_INTRO_MAX = 1000;
export const GETTING_STARTED_URL_MAX = 2000;
/** Guides one group's page lists. A first-days list longer than this stops being a starting point. */
export const GETTING_STARTED_GUIDES_MAX = 30;
/** Groups in all, published or not. */
export const GETTING_STARTED_GROUPS_MAX = 50;

/** A group is a page on this site that lists guides, or a link to a page on another site. */
export type GettingStartedKind = "page" | "link";

/** The index, or one group's page. */
export function gettingStartedHref(slug?: string) {
  return slug ? `/getting-started/${encodeURIComponent(slug)}` : "/getting-started";
}

/** A group's ID as URLs and forms carry it: a positive whole number. */
export function isGettingStartedGroupId(value: unknown): value is string {
  return typeof value === "string" && /^[1-9]\d{0,17}$/.test(value);
}

/** An https:// address with a host and no user name or password, in normalized form, or null. */
export function validGettingStartedUrl(value: string) {
  if (!/^https:\/\//i.test(value) || value.length > GETTING_STARTED_URL_MAX || /\s/.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return null;
  return url.href.length <= GETTING_STARTED_URL_MAX ? url.href : null;
}

/** The site a link goes to, such as "example.edu", shown on its card so readers know where it leads. */
export function externalSite(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** The intro as paragraphs: a blank line starts a new one, and other line breaks become spaces. */
export function introParagraphs(intro: string) {
  return intro.split(/\n\s*\n/).map((paragraph) => paragraph.replace(/\s+/g, " ").trim()).filter(Boolean);
}

export type GettingStartedFields = {
  title: string;
  /** Only read when creating: a group's URL slug doesn't change afterwards. */
  slug: string;
  kind: GettingStartedKind;
  intro: string;
  /** Set for a link, null for a page. */
  externalUrl: string | null;
  /** A page's guides, in order; empty for a link. */
  guideSlugs: string[];
  published: boolean;
};

export type GettingStartedFieldErrors = Partial<Record<"title" | "slug" | "kind" | "intro" | "externalUrl" | "guideSlugs", string>>;

function formText(form: FormData, name: string) {
  const values = form.getAll(name);
  return values.length === 1 && typeof values[0] === "string" && values[0].isWellFormed() && !values[0].includes("\0")
    ? values[0]
    : null;
}

// Control characters other than tab, line feed and carriage return.
const controlCharacter = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/;

function parseGuideSlugs(raw: string | null): string[] | null {
  if (raw === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(value) || value.length > GETTING_STARTED_GUIDES_MAX) return null;
  if (!value.every((slug): slug is string => typeof slug === "string" && isArticleSlug(slug))) return null;
  return new Set(value).size === value.length ? value : null;
}

/**
 * Reads and checks the group form. `creating` reads the URL slug too. A published page must list at
 * least one guide, so the index never links to an empty page by choice.
 */
export function parseGettingStartedForm(form: FormData, creating: boolean):
  { data: GettingStartedFields } | { fieldErrors: GettingStartedFieldErrors } {
  const fieldErrors: GettingStartedFieldErrors = {};
  const title = (formText(form, "title") ?? "").replace(/\s+/g, " ").trim();
  const slug = creating ? (formText(form, "slug") ?? "").trim() : "";
  const kind = formText(form, "kind");
  const intro = (formText(form, "intro") ?? "").replace(/\r\n?/g, "\n").trim();
  const rawUrl = (formText(form, "externalUrl") ?? "").trim();
  const published = formText(form, "published") === "on";

  if (!title || title.length > GETTING_STARTED_TITLE_MAX || controlCharacter.test(title)) {
    fieldErrors.title = `Enter a title of up to ${GETTING_STARTED_TITLE_MAX} characters.`;
  }
  if (creating) {
    if (slug.length > GETTING_STARTED_SLUG_MAX || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      fieldErrors.slug = `Use up to ${GETTING_STARTED_SLUG_MAX} lowercase letters, numbers, or hyphen-separated words.`;
    }
  }
  if (kind !== "page" && kind !== "link") fieldErrors.kind = "Choose a page on this site or a link to another site.";
  if (intro.length > GETTING_STARTED_INTRO_MAX || controlCharacter.test(intro)) {
    fieldErrors.intro = `Use ${GETTING_STARTED_INTRO_MAX.toLocaleString("en-US")} characters or fewer, as plain text.`;
  }

  let externalUrl: string | null = null;
  let guideSlugs: string[] = [];
  if (kind === "link") {
    externalUrl = validGettingStartedUrl(rawUrl);
    if (!externalUrl) fieldErrors.externalUrl = "Enter a full address that starts with https://.";
  } else if (kind === "page") {
    const parsed = parseGuideSlugs(formText(form, "guideSlugs") ?? "[]");
    if (!parsed) {
      fieldErrors.guideSlugs = `Choose up to ${GETTING_STARTED_GUIDES_MAX} different guides.`;
    } else if (published && parsed.length === 0) {
      fieldErrors.guideSlugs = "Choose at least one guide before publishing this page, or leave it unpublished.";
    } else {
      guideSlugs = parsed;
    }
  }

  if (Object.keys(fieldErrors).length) return { fieldErrors };
  return { data: { title, slug, kind: kind as GettingStartedKind, intro, externalUrl, guideSlugs, published } };
}
