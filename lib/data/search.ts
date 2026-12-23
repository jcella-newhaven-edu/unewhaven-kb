import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { queryRows } from "@/lib/postgres";
import { getRecentArticles, type Article } from "@/lib/data/articles";
import { getAllTopics } from "@/lib/data/topics";

export type SearchResult = {
  slug: string;
  title: string;
  summary: string;
  topicSlug: string;
  topicTitle: string;
};

export const FULL_SEARCH_RESULT_LIMIT = 50;
const MAX_QUERY_LENGTH = 100;
const fields = 'slug, title, summary, topic_slug AS "topicSlug"';

type Hit = Pick<Article, "slug" | "title" | "summary" | "topicSlug">;

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const synonymGroups = [
  { keywords: ["mfa", "2fa", "authenticator", "multifactor", "twofactor"], terms: 'mfa OR 2fa OR authenticator OR multifactor OR "multi factor authentication" OR "two factor authentication"' },
  { keywords: ["wifi", "wireless"], terms: 'wifi OR wi-fi OR wireless OR "wi fi"' },
];

function synonymTerms(words: string[]) {
  const keys = new Set(words.map((word) => word.normalize("NFKC").toLowerCase()
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "").replace(/\p{Dash_Punctuation}/gu, "")));
  return synonymGroups.filter(({ keywords }) => keywords.some((keyword) => keys.has(keyword)))
    .map(({ terms }) => terms).join(" OR ");
}

function textSearch(query: string, limit: number, excludeSlugs: string[] = []) {
  return queryRows<Hit>(
    `WITH search_terms AS (SELECT websearch_to_tsquery('english', $1) AS terms)
     SELECT ${fields} FROM articles CROSS JOIN search_terms
     WHERE published AND search_document @@ terms AND slug <> ALL($3::text[])
     ORDER BY ts_rank(search_document, terms) DESC, title, slug LIMIT $2`,
    [query, limit, excludeSlugs],
  );
}

/** The search text as it is searched and cached: no NULs, single spaces, at most 100 characters. */
export function normalizeSearchQuery(rawQuery: string): string {
  return rawQuery.replaceAll("\0", " ").replace(/\s+/g, " ").trim()
    .slice(0, MAX_QUERY_LENGTH).trimEnd().toWellFormed();
}

/**
 * Published articles matching a search, best first. Two searches are combined:
 *  1. Full-text search across the title, summary and body, with title matches weighted highest.
 *  2. Word prefixes in the title or summary, so half-typed words match while typing:
 *     "reset pass" finds "Reset your password".
 */
export async function searchArticles(rawQuery: string, limit = 8): Promise<SearchResult[]> {
  // Normalize before the cached call so spacing and length variants share one cache entry.
  const query = normalizeSearchQuery(rawQuery);
  if (!query) return [];
  return searchPublishedArticles(query, limit);
}

async function searchPublishedArticles(normalizedQuery: string, limit: number): Promise<SearchResult[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("articles", "topics");

  const query = normalizedQuery.replace(/[“”＂]/g, '"');

  const words = query.split(/\s+/);
  // Match any ordinary term, while keeping quoted phrases and exclusions intact.
  const advanced = /"|(^|\s)-/.test(query);
  const textQuery = advanced ? query : words.join(" OR ");

  const [textHits, prefixHits, topics] = await Promise.all([
    textSearch(textQuery, limit),
    advanced ? [] : queryRows<Hit>(
      `SELECT ${fields} FROM articles WHERE published AND NOT EXISTS (
         SELECT 1 FROM unnest($1::text[]) AS prefixes(pattern)
         WHERE title !~* pattern AND summary !~* pattern
       ) ORDER BY title, slug LIMIT $2`,
      [words.map((word) => `(^|[^[:alnum:]])${escapeRegex(word)}`), limit],
    ),
    getAllTopics(),
  ]);

  // Whole-word matches first (they're ranked), then prefix matches not already included.
  const seen = new Set<string>();
  const merged = [...textHits, ...prefixHits].filter((a) => !seen.has(a.slug) && seen.add(a.slug)).slice(0, limit);
  const synonyms = !advanced && merged.length < limit ? synonymTerms(words) : "";
  if (synonyms) merged.push(...await textSearch(synonyms, limit - merged.length, [...seen]));

  const topicTitle = new Map(topics.map((t) => [t.slug, t.title]));
  return merged.map(({ slug, title, summary, topicSlug }) => ({
    slug,
    title,
    summary,
    topicSlug,
    topicTitle: topicTitle.get(topicSlug) ?? topicSlug,
  }));
}

/** What the search dialog shows before anything is typed: the most recently updated articles. */
export async function getSearchSuggestions(limit = 5): Promise<SearchResult[]> {
  const [recent, topics] = await Promise.all([getRecentArticles(limit), getAllTopics()]);
  const topicTitle = new Map(topics.map((t) => [t.slug, t.title]));
  return recent.map(({ slug, title, summary, topicSlug }) => ({
    slug,
    title,
    summary,
    topicSlug,
    topicTitle: topicTitle.get(topicSlug) ?? topicSlug,
  }));
}
