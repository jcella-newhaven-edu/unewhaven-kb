import type { JSONContent } from "@tiptap/core";
import { articleAlertTitleMaxLength, defaultArticleAlertStatus, isArticleAlertStatus } from "@/lib/article-alert";
import { isArticleAudience, type ArticleAudience } from "@/lib/article-audience";
import { articleImageAltMaxLength, siteArticleImageSrc, validArticleImageSrc } from "@/lib/article-media";
import { parseCalendarDate } from "@/lib/date-format";
import { formField, hasAnyControlCharacter, hasControlCharacter } from "@/lib/form-fields";

export type ArticleActionState = {
  error?: string;
  fieldErrors?: Record<string, string>;
  /** The session expired or is missing: the editor can sign in again in another tab and retry. */
  signInRequired?: boolean;
};

type Validation<T> = { data: T } | { fieldErrors: Record<string, string> };
type ArticleBody = { body: JSONContent; bodyText: string };

export type ArticleInput = {
  slug: string;
  title: string;
  summary: string;
  topicSlug: string;
  topicSlugs: string[];
  published: boolean;
  content: ArticleBody | null;
  /**
   * working-draft saves without publishing, apply publishes, and submit-review saves without
   * publishing and asks an editor or administrator to publish it (student workers).
   */
  intent: "working-draft" | "apply" | "submit-review" | undefined;
  ownerId: string | null | undefined;
  reviewDueOn: string | null | undefined;
  reviewToken: string | null;
  /** Search keywords, or undefined when the form didn't send them, which keeps the saved ones. */
  keywords: string[] | undefined;
  /**
   * The related guides' slugs in order, or undefined when the form didn't send them, which keeps
   * the saved ones. The action checks that each one is an article.
   */
  relatedSlugs: string[] | undefined;
  /**
   * Who the article is written for, or undefined when the form didn't send it, which keeps the
   * saved one (a new article is for everyone).
   */
  audience: ArticleAudience | undefined;
};

const NEW_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VERSION = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const POSTGRES_BIGINT_MAX = "9223372036854775807";
const UUID = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

/** A UUID or GUID in its usual 8-4-4-4-12 form, in either case: account IDs and Entra's IDs. */
export function isUuid(value: string): boolean {
  return UUID.test(value);
}

const BLOCKS = [
  "paragraph", "heading", "bulletList", "orderedList", "blockquote", "codeBlock", "horizontalRule",
  "image", "articleTabs", "articleAccordion", "articleAlert", "table",
];
const INLINE = ["text", "hardBreak"];
const CHILDREN: Record<string, string[]> = {
  doc: BLOCKS,
  paragraph: INLINE,
  heading: INLINE,
  bulletList: ["listItem"],
  orderedList: ["listItem"],
  listItem: BLOCKS,
  blockquote: BLOCKS,
  codeBlock: ["text"],
  articleTabs: ["articleTab"],
  articleTab: BLOCKS,
  articleAccordion: ["articleAccordionItem"],
  articleAccordionItem: BLOCKS,
  articleAlert: BLOCKS,
  // Cells hold paragraphs only, so tables can't nest or hold images.
  table: ["tableRow"],
  tableRow: ["tableHeader", "tableCell"],
  tableHeader: ["paragraph"],
  tableCell: ["paragraph"],
  image: [],
  horizontalRule: [],
  hardBreak: [],
  text: [],
};
const MARKS = new Set(["bold", "italic", "underline", "strike", "code", "link"]);
const TEXT_BLOCKS = new Set([
  "doc", "listItem", "bulletList", "orderedList", "blockquote",
  "articleTabs", "articleTab", "articleAccordion", "articleAccordionItem", "articleAlert",
  "table", "tableRow", "tableHeader", "tableCell",
]);
export const articleTableMaxColumns = 12;
/** The fewest tabs in a tab group. */
export const articleTabsMin = 2;
/** The fewest sections in an accordion. */
export const articleAccordionSectionsMin = 1;
/** The most tabs in a tab group, and the most sections in an accordion. */
export const articlePanelsMax = 8;
/** The longest tab label or accordion section title. */
export const articlePanelTitleMaxLength = 80;
/** The most additional topics an article can be listed under. */
export const articleAdditionalTopicsMax = 99;

export function isArticleSlug(value: string) {
  // Existing articles can have slugs that predate the new-article naming rule.
  return value.length > 0 && value.length <= 200 && value.isWellFormed() && value !== "." && value !== ".."
    && !value.includes("/") && !value.includes("\\") && !hasAnyControlCharacter(value);
}

export function validateArticleVersion(
  form: FormData,
  slugField: "slug" | "originalSlug" = "slug",
): Validation<{ slug: string; updatedToken: string }> {
  const slug = formField(form, slugField) ?? "";
  const updatedToken = formField(form, "updatedToken") ?? "";
  if (!isArticleSlug(slug)) return { fieldErrors: { slug: "This article has an invalid URL." } };
  if (!VERSION.test(updatedToken)) {
    return { fieldErrors: { updatedToken: "Reload this page before changing the article." } };
  }
  return { data: { slug, updatedToken } };
}

export function validateArticleEditVersion(
  form: FormData,
  slugField: "slug" | "originalSlug" = "originalSlug",
): Validation<{ slug: string; updatedToken: string; draftToken: string | null }> {
  const version = validateArticleVersion(form, slugField);
  if ("fieldErrors" in version) return version;

  const draftToken = form.has("draftToken") ? formField(form, "draftToken") : "";
  if (draftToken === null || (draftToken !== "" && !VERSION.test(draftToken))) {
    return { fieldErrors: { draftToken: "Reload this page before changing the working draft." } };
  }

  return { data: { ...version.data, draftToken: draftToken || null } };
}

/** How many related guides an article can list. db/schema.sql has the same limit. */
export const relatedGuidesMax = 5;

/**
 * Checks related guide slugs: up to relatedGuidesMax article slugs, each once, and never
 * `selfSlug`, the article's own slug.
 */
export function validateRelatedSlugs(value: unknown, selfSlug?: string): { relatedSlugs: string[] } | { error: string } {
  if (!Array.isArray(value) || !value.every((slug): slug is string => typeof slug === "string" && isArticleSlug(slug))) {
    return { error: "Choose related guides from the list." };
  }
  if (value.length > relatedGuidesMax) return { error: `Choose up to ${relatedGuidesMax} related guides.` };
  if (new Set(value).size !== value.length) return { error: "Choose each related guide only once." };
  if (selfSlug !== undefined && value.includes(selfSlug)) return { error: "An article can’t be its own related guide." };
  return { relatedSlugs: value };
}

/** The editor's related guides field, a JSON array of slugs. */
function parseRelatedSlugsField(raw: string | null, selfSlug?: string) {
  if (raw === null) return { error: "Choose related guides from the list." };
  try {
    return validateRelatedSlugs(JSON.parse(raw), selfSlug);
  } catch {
    return { error: "Choose related guides from the list." };
  }
}

export const articleKeywordsMax = 20;
export const articleKeywordMaxLength = 40;

/**
 * Search keywords from the editor's text: separated by commas or new lines, each NFKC-normalized
 * with its spaces collapsed, empty ones dropped and repeats, ignoring case, kept once. Readers
 * never see them, so their case is kept only for editors.
 */
export function splitArticleKeywords(raw: string): string[] {
  const seen = new Set<string>();
  return raw.split(/[,\n]/)
    .map((keyword) => keyword.normalize("NFKC").replace(/\s+/g, " ").trim())
    .filter((keyword) => {
      const key = keyword.toLowerCase();
      if (!keyword || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/** Checks the editor's keywords text: up to articleKeywordsMax keywords of up to articleKeywordMaxLength characters. */
export function validateArticleKeywords(raw: string): { keywords: string[] } | { error: string } {
  if (raw.length > 2000 || !raw.isWellFormed() || hasControlCharacter(raw)) {
    return { error: `Use up to ${articleKeywordsMax} keywords of plain text, separated by commas.` };
  }
  const keywords = splitArticleKeywords(raw);
  if (keywords.length > articleKeywordsMax) {
    return { error: `Use up to ${articleKeywordsMax} keywords. There are ${keywords.length}.` };
  }
  const tooLong = keywords.find((keyword) => keyword.length > articleKeywordMaxLength);
  if (tooLong) {
    return { error: `Keep each keyword to ${articleKeywordMaxLength} characters or fewer. Shorten ${quoted(tooLong)}.` };
  }
  return { keywords };
}

export const reviewNoteMaxLength = 500;

/**
 * The note an editor or administrator returns a submission with: trimmed, 1 to reviewNoteMaxLength
 * characters, with line breaks and tabs allowed but no other control characters.
 */
export function validateReviewNote(form: FormData): Validation<string> {
  const note = formField(form, "note")?.replace(/\r\n?/g, "\n").trim() ?? "";
  if (!note) return { fieldErrors: { note: "Enter a note saying what to change." } };
  if (note.length > reviewNoteMaxLength) {
    return { fieldErrors: { note: `Use ${reviewNoteMaxLength} characters or fewer for the note.` } };
  }
  if (!note.isWellFormed() || hasControlCharacter(note)) {
    return { fieldErrors: { note: "Remove the special characters from the note." } };
  }
  return { data: note };
}

/** The review request token from a form: when the request was last submitted or returned. */
export function validateReviewRequestToken(form: FormData) {
  const token = formField(form, "requestToken") ?? "";
  return VERSION.test(token) ? token : null;
}

/** The slug and trash token from a Trash page form, or null if either is missing or malformed. */
export function validateTrashVersion(form: FormData): { slug: string; deletedToken: string } | null {
  const slug = formField(form, "slug") ?? "";
  const deletedToken = formField(form, "deletedToken") ?? "";
  return isArticleSlug(slug) && VERSION.test(deletedToken) ? { slug, deletedToken } : null;
}

function nonnegativeBigint(value: string | null) {
  return value !== null && /^(?:0|[1-9]\d{0,18})$/.test(value)
    && (value.length < 19 || value <= POSTGRES_BIGINT_MAX) ? value : null;
}

/** A revision ID, which is a positive PostgreSQL bigint, or null if `value` isn't one. */
export function validRevisionId(value: unknown): string | null {
  const id = typeof value === "string" ? nonnegativeBigint(value) : null;
  return id === "0" ? null : id;
}

export function validateArticleRevisionId(form: FormData) {
  return validRevisionId(formField(form, "revisionId"));
}

export function validateArticleReviewToken(form: FormData) {
  return nonnegativeBigint(formField(form, "reviewToken"));
}

/** Whether `value` is a real day as "YYYY-MM-DD", in years 1 to 9999. */
export function validReviewDate(value: string) {
  return parseCalendarDate(value) !== null;
}

/** The form's review due date, or null when it is empty, which clears it. */
export function validateReviewDueOn(form: FormData): Validation<string | null> {
  const value = formField(form, "reviewDueOn");
  return value === null || (value !== "" && !validReviewDate(value))
    ? { fieldErrors: { reviewDueOn: "Enter a valid review date." } }
    : { data: value || null };
}

export function validateArticle(form: FormData, originalSlug?: string): Validation<ArticleInput> {
  const rawSlug = formField(form, "slug") ?? "";
  // Keep an existing URL exactly as supplied when the editor has left it unchanged.
  const slug = rawSlug === originalSlug ? rawSlug : rawSlug.trim();
  const title = formField(form, "title")?.trim() ?? "";
  const summary = formField(form, "summary")?.trim();
  const topicSlug = formField(form, "topicSlug") ?? "";
  const additional = form.getAll("additionalTopicSlug");
  const additionalTopics = additional.filter((value): value is string => typeof value === "string" && validTopicSlug(value));
  const intent = formField(form, "intent");
  const published = form.has("published") ? formField(form, "published") : String(intent === "apply");
  const owner = formField(form, "ownerId");
  const review = form.has("reviewDueOn") ? validateReviewDueOn(form) : undefined;
  const changesReview = originalSlug !== undefined && (form.has("ownerId") || form.has("reviewDueOn"));
  const reviewToken = changesReview ? validateArticleReviewToken(form) : null;
  const rawKeywords = form.has("keywords") ? formField(form, "keywords") : undefined;
  const keywords = rawKeywords === undefined ? undefined
    : rawKeywords === null ? { error: "Enter the keywords in one field." } : validateArticleKeywords(rawKeywords);
  const related = form.has("relatedSlugs") ? parseRelatedSlugsField(formField(form, "relatedSlugs"), originalSlug) : undefined;
  const audience = form.has("audience") ? formField(form, "audience") : undefined;
  const fieldErrors: Record<string, string> = {};

  if (rawSlug !== originalSlug) {
    if (slug.length > 96 || !NEW_SLUG.test(slug)) {
      fieldErrors.slug = "Use up to 96 lowercase letters, numbers, or hyphen-separated words.";
    } else if (slug === "new") {
      fieldErrors.slug = "The slug “new” is reserved. Choose another URL.";
    }
  }
  if (title.length === 0 || title.length > 160 || !title.isWellFormed()) {
    fieldErrors.title = "Enter a title between 1 and 160 characters.";
  } else if (hasAnyControlCharacter(title)) {
    fieldErrors.title = "Remove tabs and other special characters from the title.";
  }
  if (summary === undefined || summary.length > 500 || !summary.isWellFormed()) {
    fieldErrors.summary = "Use 500 characters or fewer for the summary.";
  } else if (hasControlCharacter(summary)) {
    // The summary is several lines of text, so tabs and line breaks are allowed.
    fieldErrors.summary = "Remove the special characters from the summary.";
  }
  if (!validTopicSlug(topicSlug)) {
    fieldErrors.topicSlug = "Choose an existing topic.";
  }
  if (additional.length > articleAdditionalTopicsMax || additional.length !== additionalTopics.length) {
    fieldErrors.additionalTopicSlug = `Choose up to ${articleAdditionalTopicsMax} existing additional topics.`;
  } else if (additionalTopics.includes(topicSlug) || new Set(additionalTopics).size !== additionalTopics.length) {
    fieldErrors.additionalTopicSlug = "Choose each topic only once.";
  }
  if (published !== "true" && published !== "false") {
    fieldErrors.published = "Choose Draft or Published.";
  }
  if (form.has("intent") && intent !== "working-draft" && intent !== "apply" && intent !== "submit-review") {
    fieldErrors.intent = "Choose how to save the article.";
  }
  if (form.has("ownerId") && (owner === null || (owner !== "" && !isUuid(owner)))) {
    fieldErrors.ownerId = "Choose a valid editorial account.";
  }
  if (review && "fieldErrors" in review) Object.assign(fieldErrors, review.fieldErrors);
  if (changesReview && reviewToken === null) {
    fieldErrors.reviewToken = "Undo your review changes, then save again.";
  }
  if (keywords && "error" in keywords) fieldErrors.keywords = keywords.error;
  if (related && "error" in related) fieldErrors.relatedSlugs = related.error;
  if (audience !== undefined && !isArticleAudience(audience)) {
    fieldErrors.audience = "Choose Everyone, Students only, or Faculty and staff only.";
  }

  let content: ArticleBody | null = null;
  if (originalSlug === undefined || form.has("body")) {
    const body = formField(form, "body");
    try {
      content = parseArticleBody(body);
    } catch (error) {
      fieldErrors.body = error instanceof Error ? error.message : "Check the article body.";
    }
  }

  if (Object.keys(fieldErrors).length > 0) return { fieldErrors };
  return {
    data: {
      slug, title, summary: summary ?? "", topicSlug, topicSlugs: [topicSlug, ...additionalTopics],
      // Submitting for review never publishes, whatever the published field says.
      published: published === "true" && intent !== "working-draft" && intent !== "submit-review", content,
      intent: intent === "working-draft" || intent === "apply" || intent === "submit-review" ? intent : undefined,
      // PostgreSQL writes UUIDs in lower case, so the save can tell an unchanged owner.
      ownerId: form.has("ownerId") ? owner?.toLowerCase() || null : undefined,
      reviewDueOn: review && "data" in review ? review.data : undefined,
      reviewToken,
      keywords: keywords && "keywords" in keywords ? keywords.keywords : undefined,
      relatedSlugs: related && "relatedSlugs" in related ? related.relatedSlugs : undefined,
      audience: isArticleAudience(audience) ? audience : undefined,
    },
  };
}

function validTopicSlug(value: string) {
  return value.length > 0 && value.length <= 200 && value.isWellFormed() && !hasAnyControlCharacter(value);
}

/** The site's own origin from ADMIN_ORIGIN, or null when it isn't set. */
function configuredSiteOrigin() {
  const value = process.env.ADMIN_ORIGIN?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : null;
  } catch {
    return null;
  }
}

// Shows a rejected value in an error message: shortened, with control characters (C0, DEL and C1)
// made visible as U+FFFD.
export function quoted(value: string) {
  const characters = Array.from(value.toWellFormed().replace(/[\u0000-\u001f\u007f-\u009f]/g, "\uFFFD"));
  return `“${characters.length > 60 ? `${characters.slice(0, 59).join("")}…` : characters.join("")}”`;
}

/**
 * The text around the first control character hasControlCharacter refuses, for quoted(): up to 25
 * characters either side, with tabs and line breaks as spaces so only the refused one is marked.
 */
function aroundControlCharacter(text: string) {
  const at = text.search(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/);
  const start = Math.max(0, at - 25);
  const excerpt = text.slice(start, at + 26).replace(/[\t\n\r]/g, " ");
  return `${start > 0 ? "…" : ""}${excerpt}${at + 26 < text.length ? "…" : ""}`;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validHref(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048 || !value.isWellFormed() || hasAnyControlCharacter(value)
    || /\s/.test(value) || value.includes("\\")) return false;
  if (value.startsWith("#") || (value.startsWith("/") && !value.startsWith("//"))) return true;
  if (!/^(https?:\/\/|mailto:)/i.test(value)) return false;
  try {
    const parsed = new URL(value);
    return !parsed.username && !parsed.password && !!parsed.pathname
      && (parsed.protocol === "mailto:" || !!parsed.hostname);
  } catch {
    return false;
  }
}

function validateMark(value: unknown): NonNullable<JSONContent["marks"]>[number] {
  if (!isRecord(value) || typeof value.type !== "string" || !MARKS.has(value.type)) {
    throw new Error("The article contains unsupported text formatting.");
  }
  if (value.type !== "link") return { type: value.type };

  const href = isRecord(value.attrs) && typeof value.attrs.href === "string" ? value.attrs.href.trim() : null;
  if (!validHref(href)) {
    const rule = "Use links starting with https://, http://, mailto:, /, or #.";
    throw new Error(href ? `${rule} Change the link to ${quoted(href)}.` : rule);
  }
  return { type: "link", attrs: { href } };
}

/**
 * Reads and checks an article body. Uploaded images linked by their full address on siteOrigin
 * (ADMIN_ORIGIN by default) are stored by path, and other addresses on the site are refused.
 */
export function parseArticleBody(raw: string | null, siteOrigin = configuredSiteOrigin()): ArticleBody {
  if (raw === null || raw.length > 200_000) {
    throw new Error("Enter an article body smaller than 200,000 characters.");
  }
  let document: unknown;
  try {
    document = JSON.parse(raw);
  } catch {
    throw new Error("The article body could not be read.");
  }

  let nodeCount = 0;
  let imageCount = 0;
  let tableCount = 0;
  function readNode(value: unknown, allowed: string[], depth: number): JSONContent {
    nodeCount += 1;
    if (nodeCount > 5000 || depth > 24) throw new Error("The article body contains too many nested elements.");
    if (!isRecord(value) || typeof value.type !== "string" || !allowed.includes(value.type)) {
      throw new Error("The article body contains an unsupported element.");
    }

    const type = value.type;
    const node: JSONContent = { type };
    // Numbered before its cells are read, so messages about a cell name the right table.
    const tableNumber = type === "table" ? ++tableCount : tableCount;
    const childTypes = CHILDREN[type];
    if (value.content !== undefined) {
      if (!Array.isArray(value.content) || childTypes.length === 0) {
        throw new Error("The article body contains invalid nested content.");
      }
      node.content = value.content.map((child) => readNode(child, childTypes, depth + 1));
    }
    if (type === "text") {
      if (typeof value.text !== "string" || !value.text || !value.text.isWellFormed()) {
        throw new Error("The article body contains invalid text.");
      }
      // Tabs and line breaks are allowed, as code examples use them.
      if (hasControlCharacter(value.text)) {
        throw new Error(`Remove the special characters, shown here as \uFFFD, from the article body text ${quoted(aroundControlCharacter(value.text))}. They can come from text pasted from another program.`);
      }
      node.text = value.text;
    }
    if (value.marks !== undefined) {
      if ((type !== "text" && type !== "hardBreak") || !Array.isArray(value.marks) || value.marks.length > MARKS.size) {
        throw new Error("The article contains unsupported text formatting.");
      }
      const marks = value.marks.map(validateMark);
      // A line break shows no formatting. TipTap marks one inside a selection that is made a link,
      // which would make it a link of its own, so its marks are checked but not kept.
      if (type === "text") node.marks = marks;
    }
    const attrs = isRecord(value.attrs) ? value.attrs : {};
    if (type === "heading") {
      if (attrs.level !== 2 && attrs.level !== 3) throw new Error("Use level 2 or 3 for article headings.");
      node.attrs = { level: attrs.level };
    }
    if (type === "orderedList" && attrs.start != null) {
      if (!Number.isSafeInteger(attrs.start) || Number(attrs.start) < 1 || Number(attrs.start) > 10000) {
        throw new Error("Start numbered lists at a number between 1 and 10,000.");
      }
      node.attrs = { start: attrs.start };
    }
    if (type === "codeBlock" && typeof attrs.language === "string" && /^[\w+-]{1,40}$/.test(attrs.language)) {
      node.attrs = { language: attrs.language };
    }
    if (type === "image") {
      imageCount += 1;
      const given = typeof attrs.src === "string" ? attrs.src.trim() : null;
      const src = given === null ? null : siteArticleImageSrc(given, siteOrigin);
      const alt = attrs.alt ?? "";
      if (given !== null && src === null) {
        throw new Error(`Image ${imageCount} points at ${quoted(given)} on this site. Upload the image instead.`);
      }
      if (!validArticleImageSrc(src)) throw new Error("Use an HTTPS image URL or an uploaded image.");
      if (typeof alt !== "string" || alt.length > articleImageAltMaxLength || !alt.isWellFormed()) {
        throw new Error(`Use up to ${articleImageAltMaxLength} characters for image descriptions.`);
      }
      if (hasAnyControlCharacter(alt)) throw new Error(`Remove tabs and other special characters from the alt text of image ${imageCount}.`);
      if (!alt.trim()) throw new Error(`Enter alt text that describes image ${imageCount}.`);
      node.attrs = { src, alt: alt.trim() };
    }
    // These messages spell out articleTabsMin, articleAccordionSectionsMin and articlePanelsMax.
    if (type === "articleTabs"
      && (!node.content || node.content.length < articleTabsMin || node.content.length > articlePanelsMax)) {
      throw new Error("Use between two and eight tabs in each tab group.");
    }
    if (type === "articleAccordion"
      && (!node.content || node.content.length < articleAccordionSectionsMin || node.content.length > articlePanelsMax)) {
      throw new Error("Use between one and eight sections in each accordion.");
    }
    if (type === "articleTab" || type === "articleAccordionItem") {
      const tab = type === "articleTab";
      const attr = tab ? "label" : "title";
      const name = typeof attrs[attr] === "string" ? attrs[attr].trim() : "";
      if (!name || name.length > articlePanelTitleMaxLength || !name.isWellFormed()) {
        throw new Error(tab
          ? `Enter a tab label between 1 and ${articlePanelTitleMaxLength} characters.`
          : `Enter an accordion section title between 1 and ${articlePanelTitleMaxLength} characters.`);
      }
      if (hasAnyControlCharacter(name)) {
        throw new Error(tab
          ? "Remove tabs and other special characters from the tab labels."
          : "Remove tabs and other special characters from the accordion section titles.");
      }
      if (!node.content?.length) {
        throw new Error(tab
          ? "Include a paragraph or another block in each tab."
          : "Include a paragraph or another block in each accordion section.");
      }
      node.attrs = { [attr]: name };
    }
    if (type === "articleAlert") {
      const { status = defaultArticleAlertStatus, title = "" } = attrs;
      if (!isArticleAlertStatus(status)) throw new Error("Choose a supported alert status.");
      const trimmedTitle = typeof title === "string" ? title.trim() : null;
      if (trimmedTitle === null || trimmedTitle.length > articleAlertTitleMaxLength || !trimmedTitle.isWellFormed()) {
        throw new Error(`Use up to ${articleAlertTitleMaxLength} characters for the alert title.`);
      }
      if (hasAnyControlCharacter(trimmedTitle)) throw new Error("Remove tabs and other special characters from the alert titles.");
      if (!node.content?.length) throw new Error("Include a paragraph or another block in each alert.");
      node.attrs = { status, title: trimmedTitle };
    }
    if (type === "tableHeader" || type === "tableCell") {
      // Merged cells aren't supported: the editor reads pasted spans as single cells.
      for (const span of ["colspan", "rowspan"]) {
        if (attrs[span] != null && attrs[span] !== 1) {
          throw new Error(`Table ${tableNumber} has merged cells. Split them so each cell spans one row and one column.`);
        }
      }
      // Column widths and alignment aren't kept: articles show every table the same way.
      if (!node.content?.length) node.content = [{ type: "paragraph" }];
    }
    if (type === "table") validateTable(node, tableNumber);
    if (type === "listItem" && node.content?.[0]?.type !== "paragraph") {
      throw new Error("The article body contains an invalid list item.");
    }
    if ((type === "bulletList" || type === "orderedList" || type === "blockquote") && !node.content?.length) {
      throw new Error("The article body contains an empty list or quote.");
    }
    return node;
  }

  function validateTable(table: JSONContent, number: number) {
    const rows = table.content ?? [];
    if (!rows.length) throw new Error(`Table ${number} has no rows. Add rows to it or delete it.`);
    if (rows.some((row) => !row.content?.length)) {
      throw new Error(`Table ${number} has an empty row. Add cells to it or delete it.`);
    }
    const columns = rows[0].content!.length;
    if (columns > articleTableMaxColumns) {
      throw new Error(`Use up to ${articleTableMaxColumns} columns in table ${number}.`);
    }
    if (rows.some((row) => row.content!.length !== columns)) {
      throw new Error(`Give every row in table ${number} the same number of cells.`);
    }
    if (rows[0].content!.some((cell) => cell.type !== "tableHeader")) {
      throw new Error(`Make the first row of table ${number} a header row: select a cell in it and choose Table options, then Toggle header row.`);
    }
    if (rows[0].content!.some((cell) => !extractText(cell).trim())) {
      throw new Error(`Enter a column heading in every header cell of table ${number}.`);
    }
    if (rows.slice(1).some((row) => row.content!.some((cell) => cell.type !== "tableCell"))) {
      throw new Error(`Use header cells only in the first row of table ${number}.`);
    }
    if (rows.length < 2) throw new Error(`Add a row below the header row of table ${number}.`);
  }

  function extractText(node: JSONContent): string {
    if (node.type === "hardBreak") return "\n";
    if (node.type === "image") return node.attrs?.alt ?? "";
    const separator = TEXT_BLOCKS.has(node.type ?? "") ? "\n" : "";
    const content = node.text ?? node.content?.map(extractText).join(separator) ?? "";
    if (node.type === "articleTab") return `${node.attrs?.label}\n${content}`;
    if (node.type === "articleAccordionItem") return `${node.attrs?.title}\n${content}`;
    if (node.type === "articleAlert" && node.attrs?.title) {
      return content ? `${node.attrs.title}\n${content}` : node.attrs.title;
    }
    return content;
  }

  const body = readNode(document, ["doc"], 0);
  return { body, bodyText: extractText(body).trim() };
}
