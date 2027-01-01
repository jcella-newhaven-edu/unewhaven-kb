import "server-only";
import type { JSONContent } from "@tiptap/core";
import { articleImageMaxBytes, articleImageMaxMiB, isArticleImageId } from "@/lib/article-media";
import { detectArticleImageType } from "@/lib/article-media-server";
import { defaultTopicIcon, isTopicIcon } from "@/lib/topic-icons";
import {
  isTopicDescription,
  isTopicSortOrder,
  topicDescriptionMax,
  topicDescriptionMessage,
  topicTitleError,
  topicTitleMax,
  topicTitleMessage,
} from "./topic-validation";
import { articleAudiences, defaultArticleAudience, isArticleAudience, type ArticleAudience } from "@/lib/article-audience";
import { GETTING_STARTED_GUIDES_MAX, parseGettingStartedForm } from "@/lib/getting-started";
import { parseSynonymTerms, splitSynonymTerms, SYNONYM_TERMS_MAX, SYNONYM_TERMS_MIN } from "@/lib/search-synonyms";
import {
  transferFormat,
  transferIssueLimit,
  transferMaxBytes,
  transferMaxMiB,
  transferMaxRecords,
  transferVersion,
  type TransferArticle,
  type TransferGettingStartedGroup,
  type TransferRedirect,
  type TransferSynonymGroup,
  type TransferTopic,
} from "./content-transfer-types";
import { articleKeywordsMax, isArticleSlug, isRecord, relatedGuidesMax, validateArticle, validateRelatedSlugs } from "./validation";

export type ValidatedTransfer = {
  topics: TransferTopic[];
  articles: (TransferArticle & { bodyText: string; keywords: string[]; relatedSlugs: string[]; audience: ArticleAudience })[];
  images: { id: string; contentType: string; content: Buffer }[];
  redirects: TransferRedirect[];
  synonymGroups: TransferSynonymGroup[];
  gettingStartedGroups: TransferGettingStartedGroup[];
};

const maxEncodedImageLength = Math.ceil(articleImageMaxBytes / 3) * 4;
const slugError = "Use a valid URL slug without #, ?, or %. The slug “new” is reserved.";

export function validTransferSlug(value: unknown): value is string {
  // Next.js escapes these delimiters in dynamic params, so they can't round-trip as slugs.
  return typeof value === "string" && isArticleSlug(value) && value !== "new" && !/[#?%]/.test(value);
}

function textField(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.length <= maxLength && value.isWellFormed() && !value.includes("\0");
}

function parseTopic(value: unknown): TransferTopic | string {
  if (!isRecord(value)) return "Expected a topic object.";

  const { slug, title, description = "", sortOrder = 0, parentSlug = null, icon = defaultTopicIcon } = value;
  if (!validTransferSlug(slug)) return slugError;
  // As the Topics form checks them (see topic-validation.ts).
  if (typeof title !== "string") return topicTitleMessage;
  const titleError = topicTitleError(title.trim()) ?? (textField(title.trim(), topicTitleMax) ? null : topicTitleMessage);
  if (titleError) return titleError;
  if (typeof description !== "string" || !textField(description.trim(), topicDescriptionMax) || !isTopicDescription(description.trim())) {
    return topicDescriptionMessage;
  }
  if (typeof sortOrder !== "number" || !isTopicSortOrder(sortOrder)) {
    return "Enter a whole-number sort order between -2,147,483,648 and 2,147,483,647.";
  }
  if (parentSlug !== null && !validTransferSlug(parentSlug)) return "Use a valid parent topic slug or null.";
  if (parentSlug === slug) return "Choose a different slug for the parent topic.";
  if (!isTopicIcon(icon)) return "Choose an icon from the topic icon catalog.";

  return { slug, title: title.trim(), description: description.trim(), sortOrder, parentSlug, icon };
}

export function paragraphsFromText(value: string): JSONContent {
  const paragraphs = value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return {
    type: "doc",
    content: paragraphs.length
      ? paragraphs.map((text) => ({ type: "paragraph", content: [{ type: "text", text }] }))
      : [{ type: "paragraph" }],
  };
}

function parseArticle(value: unknown): ValidatedTransfer["articles"][number] | string {
  if (!isRecord(value)) return "Expected an article object.";
  const { slug, title, summary = "", topicSlug, additionalTopicSlugs = [], published = false, body, bodyText, keywords = [], relatedSlugs = [],
    audience = defaultArticleAudience } = value;
  if (!validTransferSlug(slug)) return slugError;
  if (typeof title !== "string") return "Enter a title.";
  if (typeof summary !== "string") return "Enter a text summary.";
  if (!validTransferSlug(topicSlug)) return "Enter a valid primary topic slug.";
  if (!Array.isArray(additionalTopicSlugs) || additionalTopicSlugs.length > 99 || !additionalTopicSlugs.every(validTransferSlug)) {
    return "Use an array of up to 99 valid additional topic slugs.";
  }
  if (typeof published !== "boolean") return "Use true or false for published.";
  if (!Array.isArray(keywords) || keywords.length > articleKeywordsMax || !keywords.every((keyword) => typeof keyword === "string")) {
    return `Use an array of up to ${articleKeywordsMax} keyword strings for keywords.`;
  }
  const related = validateRelatedSlugs(relatedSlugs, slug);
  if ("error" in related || !related.relatedSlugs.every((relatedSlug) => validTransferSlug(relatedSlug))) {
    return `Use an array of up to ${relatedGuidesMax} different article slugs, other than the article’s own, for relatedSlugs.`;
  }
  if (!isArticleAudience(audience)) return `Use ${articleAudiences.map((value) => `"${value}"`).join(", ")} for audience.`;
  if (body === undefined ? !textField(bodyText, 200_000) : !isRecord(body)) {
    return "Provide a rich-text body or plain bodyText.";
  }

  const article = new FormData();
  article.set("slug", slug);
  article.set("title", title);
  article.set("summary", summary);
  article.set("topicSlug", topicSlug);
  for (const additionalSlug of additionalTopicSlugs) article.append("additionalTopicSlug", additionalSlug);
  article.set("published", String(published));
  // Checked as the editor checks them, so an import can't store keywords a save would refuse.
  article.set("keywords", keywords.join(", "));
  article.set("audience", audience);

  try {
    const document = body === undefined && typeof bodyText === "string" ? paragraphsFromText(bodyText) : body;
    article.set("body", JSON.stringify(document));
  } catch {
    return "The article body could not be read.";
  }

  const checked = validateArticle(article, slug);
  if ("fieldErrors" in checked) return Object.values(checked.fieldErrors).join(" ");
  if (!checked.data.content) return "Provide article content.";

  return {
    slug,
    title: checked.data.title,
    summary: checked.data.summary,
    topicSlug,
    additionalTopicSlugs: checked.data.topicSlugs.slice(1),
    published,
    ...checked.data.content,
    keywords: checked.data.keywords ?? [],
    relatedSlugs: related.relatedSlugs,
    audience: checked.data.audience ?? defaultArticleAudience,
  };
}

function parseImage(value: unknown): ValidatedTransfer["images"][number] | string {
  if (!isRecord(value)) return "Expected an image object.";
  const { id, contentType, data } = value;
  if (!isArticleImageId(id)) return "Use a lowercase UUID for the image ID.";
  if (typeof contentType !== "string") return "Specify an image content type.";
  if (typeof data !== "string" || data.length === 0 || data.length % 4 !== 0 || data.length > maxEncodedImageLength) {
    return `Provide base64 image data up to ${articleImageMaxMiB} MiB when decoded.`;
  }

  const content = Buffer.from(data, "base64");
  if (content.length === 0 || content.length > articleImageMaxBytes || content.toString("base64") !== data) {
    return `Provide valid base64 image data up to ${articleImageMaxMiB} MiB when decoded.`;
  }
  if (detectArticleImageType(content) !== contentType) {
    return "Use PNG, JPEG, GIF, or WebP data matching the declared content type.";
  }

  return { id, contentType, content };
}

function parseRedirect(value: unknown): TransferRedirect | string {
  if (!isRecord(value)) return "Expected a redirect object.";
  const { oldSlug, articleSlug } = value;
  if (!validTransferSlug(oldSlug)) return `Old slug: ${slugError}`;
  if (!validTransferSlug(articleSlug)) return "Enter a valid article slug.";
  if (oldSlug === articleSlug) return "Use an old slug that differs from the article slug.";
  return { oldSlug, articleSlug };
}

function parseSynonymGroup(value: unknown): TransferSynonymGroup | string {
  if (!isRecord(value)) return "Expected a synonym group object.";
  const { terms } = value;
  if (!Array.isArray(terms) || terms.length > SYNONYM_TERMS_MAX || !terms.every((term) => typeof term === "string")) {
    return `Use an array of ${SYNONYM_TERMS_MIN} to ${SYNONYM_TERMS_MAX} term strings for terms.`;
  }
  // Checked and normalized as the Search synonyms form does, so an import can't store a group a
  // save would refuse. As in the form, a comma separates terms.
  const parsed = parseSynonymTerms(terms.join(", "));
  return "error" in parsed ? parsed.error : { terms: parsed.terms };
}

/**
 * What a file may hold one synonym group of: its terms as the file is read, in any order. The
 * same terms in another order are the same group.
 */
export function synonymGroupKey(terms: readonly string[]) {
  return splitSynonymTerms(terms.join(", ")).sort().join(", ");
}

function parseGettingStartedGroup(value: unknown): TransferGettingStartedGroup | string {
  if (!isRecord(value)) return "Expected a getting started group object.";
  const { slug, title, intro = "", externalUrl = null, published = false, guideSlugs = [] } = value;
  if (typeof slug !== "string") return "Enter a URL slug.";
  if (typeof title !== "string") return "Enter a title.";
  if (typeof intro !== "string") return "Enter a text intro.";
  if (externalUrl !== null && typeof externalUrl !== "string") return "Use an https:// address, or null for a page on this site, for externalUrl.";
  if (typeof published !== "boolean") return "Use true or false for published.";
  if (!Array.isArray(guideSlugs) || guideSlugs.length > GETTING_STARTED_GUIDES_MAX || !guideSlugs.every(validTransferSlug)) {
    return `Use an array of up to ${GETTING_STARTED_GUIDES_MAX} different article slugs for guideSlugs.`;
  }
  if (externalUrl !== null && guideSlugs.length) {
    return "A link to another site lists no guides. Use an empty guideSlugs array, or null for externalUrl.";
  }

  // Checked and tidied as the Getting started form does, so an import can't store a group a save
  // would refuse, with one exception: a published page may list no guides. Exports leave out
  // guides in the trash, so a published page whose guides are all there has none in the file;
  // readers don't see such a page, as on the site it came from.
  const group = new FormData();
  group.set("slug", slug);
  group.set("title", title);
  group.set("kind", externalUrl === null ? "page" : "link");
  group.set("intro", intro);
  group.set("externalUrl", externalUrl ?? "");
  group.set("guideSlugs", JSON.stringify(guideSlugs));
  if (published && (externalUrl !== null || guideSlugs.length)) group.set("published", "on");
  const checked = parseGettingStartedForm(group, true);
  if ("fieldErrors" in checked) return Object.values(checked.fieldErrors).join(" ");

  const { data } = checked;
  return { slug: data.slug, title: data.title, intro: data.intro, externalUrl: data.externalUrl, published, guideSlugs: data.guideSlugs };
}

/** Each redirect must lead to an article in the file, and must not hide one. */
function checkRedirects(redirects: TransferRedirect[], articles: { slug: string }[], issues: string[]) {
  const articleSlugs = new Set(articles.map(({ slug }) => slug));
  for (const [index, { oldSlug, articleSlug }] of redirects.entries()) {
    if (issues.length >= transferIssueLimit) return;
    if (!articleSlugs.has(articleSlug)) {
      issues.push(`Redirect ${index + 1}. Article “${articleSlug}” is not in this file.`);
    } else if (articleSlugs.has(oldSlug)) {
      issues.push(`Redirect ${index + 1}. “${oldSlug}” is also an article slug in this file.`);
    }
  }
}

function parseEntries<Entry extends object>(
  values: unknown[],
  kind: string,
  parse: (value: unknown) => Entry | string,
  identifier: (entry: Entry) => string,
  issues: string[],
): Entry[] {
  const entries: Entry[] = [];
  const identifiers = new Set<string>();
  for (const [index, value] of values.entries()) {
    if (issues.length >= transferIssueLimit) break;
    const parsed = parse(value);
    if (typeof parsed === "string") {
      issues.push(`${kind} ${index + 1}. ${parsed}`);
      continue;
    }

    const key = identifier(parsed);
    if (identifiers.has(key)) {
      issues.push(`${kind} ${index + 1}. “${key}” appears more than once.`);
      continue;
    }
    identifiers.add(key);
    entries.push(parsed);
  }
  return entries;
}

export function parseContentTransfer(raw: string): { data: ValidatedTransfer } | { issues: string[] } {
  if (Buffer.byteLength(raw, "utf8") > transferMaxBytes) {
    return { issues: [`Choose a JSON file no larger than ${transferMaxMiB} MiB.`] };
  }

  let document: unknown;
  try {
    document = JSON.parse(raw);
  } catch {
    return { issues: ["Choose a valid JSON file."] };
  }
  if (!isRecord(document) || document.format !== transferFormat || document.version !== transferVersion) {
    return { issues: [`Use a ${transferFormat} version ${transferVersion} content file.`] };
  }

  const { topics, articles, images = [], redirects = [], synonymGroups = [], gettingStartedGroups = [] } = document;
  if (!Array.isArray(topics) || !Array.isArray(articles) || !Array.isArray(images) || !Array.isArray(redirects)
    || !Array.isArray(synonymGroups) || !Array.isArray(gettingStartedGroups)) {
    return {
      issues: ["Provide topics and articles arrays. If included, images, redirects, synonymGroups and gettingStartedGroups must also be arrays."],
    };
  }
  if ([topics, articles, images, redirects, synonymGroups, gettingStartedGroups].some((entries) => entries.length > transferMaxRecords)) {
    return { issues: [`Use at most ${transferMaxRecords.toLocaleString("en-US")} records in each array.`] };
  }

  const issues: string[] = [];
  const data = {
    topics: parseEntries(topics, "Topic", parseTopic, (topic) => topic.slug, issues),
    articles: parseEntries(articles, "Article", parseArticle, (article) => article.slug, issues),
    images: parseEntries(images, "Image", parseImage, (image) => image.id, issues),
    redirects: parseEntries(redirects, "Redirect", parseRedirect, (redirect) => redirect.oldSlug, issues),
    synonymGroups: parseEntries(synonymGroups, "Synonym group", parseSynonymGroup, (group) => synonymGroupKey(group.terms), issues),
    gettingStartedGroups: parseEntries(gettingStartedGroups, "Getting started group", parseGettingStartedGroup, (group) => group.slug, issues),
  };
  if (!issues.length) checkRedirects(data.redirects, data.articles, issues);
  return issues.length ? { issues } : { data };
}
