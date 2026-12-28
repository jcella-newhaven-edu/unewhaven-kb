import "server-only";
import { unstable_rethrow } from "next/navigation";
import { audiencesForFilter, type ArticleAudience, type AudienceFilter } from "@/lib/article-audience";
import { queryRows } from "@/lib/postgres";
import { getRecentArticles, type Article } from "@/lib/data/articles";
import { getSearchSynonymGroups } from "@/lib/data/search-synonyms";
import { getAllTopics } from "@/lib/data/topics";
import { synonymQuery, synonymSearchTerms } from "@/lib/search-synonyms";
import { throttledLog } from "@/lib/throttled-log";

export type SearchResult = {
  slug: string;
  title: string;
  summary: string;
  topicSlug: string;
  topicTitle: string;
  audience: ArticleAudience;
};

export const FULL_SEARCH_RESULT_LIMIT = 50;
const MAX_QUERY_LENGTH = 100;
const fields = 'slug, title, summary, topic_slug AS "topicSlug", audience';

type Hit = Pick<Article, "slug" | "title" | "summary" | "topicSlug" | "audience">;

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The query for the synonym groups the search's words are in, or "" if there are none. Groups are
 * managed on the admin Search synonyms page. If they can't be read, the search goes on without
 * them: the results it already has are still worth showing.
 */
async function synonymTerms(words: string[]) {
  try {
    return synonymQuery(synonymSearchTerms(words, await getSearchSynonymGroups()));
  } catch (error) {
    unstable_rethrow(error);
    throttledLog("error", "Search synonyms could not be loaded.", { error });
    return "";
  }
}

// The audiences to search, or null for every one. Matches the Audience filter on the results page.
type Audiences = ArticleAudience[] | null;

function textSearch(query: string, limit: number, audiences: Audiences, excludeSlugs: string[] = []) {
  return queryRows<Hit>(
    `WITH search_terms AS (SELECT websearch_to_tsquery('english', $1) AS terms)
     SELECT ${fields} FROM articles CROSS JOIN search_terms
     WHERE published AND search_document @@ terms AND slug <> ALL($3::text[])
       AND ($4::text[] IS NULL OR audience = ANY($4::text[]))
     ORDER BY ts_rank(search_document, terms) DESC, title, slug LIMIT $2`,
    [query, limit, excludeSlugs, audiences],
  );
}

/** The search text as it is searched: no NULs, single spaces, at most 100 characters. */
export function normalizeSearchQuery(rawQuery: string): string {
  return rawQuery.replaceAll("\0", " ").replace(/\s+/g, " ").trim()
    .slice(0, MAX_QUERY_LENGTH).trimEnd().toWellFormed();
}

/**
 * Published articles matching a search, best first. Two searches are combined:
 *  1. Full-text search across the title, search keywords, summary and body, with title and keyword
 *     matches weighted highest.
 *  2. Word prefixes in the title or summary, so half-typed words match while typing:
 *     "reset pass" finds "Reset your password".
 *
 * When those find fewer than `limit`, the words' synonym groups are searched for the rest.
 *
 * `audience` narrows the results as the Audience filter does: Students leaves out guides for faculty
 * and staff only, and the other way round. It is applied in the queries, so a narrowed search still
 * finds up to `limit` guides.
 *
 * Not cached: each query anyone types would get its own entry in the in-memory cache and push
 * out article and topic data. The topic list and the synonym groups it reads are cached. The
 * search dialog's requests (/api/search) and the results page (/search) are rate-limited at the
 * reverse proxy.
 */
export async function searchArticles(rawQuery: string, limit = 8, audience: AudienceFilter = "all"): Promise<SearchResult[]> {
  const query = normalizeSearchQuery(rawQuery).replace(/[“”＂]/g, '"');
  if (!query) return [];

  const words = query.split(/\s+/);
  // Match any ordinary term, while keeping quoted phrases and exclusions intact.
  const advanced = /"|(^|\s)-/.test(query);
  const textQuery = advanced ? query : words.join(" OR ");
  const audiences = audiencesForFilter(audience);

  const [textHits, prefixHits, topics] = await Promise.all([
    textSearch(textQuery, limit, audiences),
    advanced ? [] : queryRows<Hit>(
      `SELECT ${fields} FROM articles WHERE published AND ($3::text[] IS NULL OR audience = ANY($3::text[])) AND NOT EXISTS (
         SELECT 1 FROM unnest($1::text[]) AS prefixes(pattern)
         WHERE title !~* pattern AND summary !~* pattern
       ) ORDER BY title, slug LIMIT $2`,
      [words.map((word) => `(^|[^[:alnum:]])${escapeRegex(word)}`), limit, audiences],
    ),
    getAllTopics(),
  ]);

  // Whole-word matches first (they're ranked), then prefix matches not already included.
  const seen = new Set<string>();
  const merged = [...textHits, ...prefixHits].filter((a) => !seen.has(a.slug) && seen.add(a.slug)).slice(0, limit);
  const synonyms = !advanced && merged.length < limit ? await synonymTerms(words) : "";
  if (synonyms) merged.push(...await textSearch(synonyms, limit - merged.length, audiences, [...seen]));

  const topicTitle = new Map(topics.map((t) => [t.slug, t.title]));
  return merged.map(({ slug, title, summary, topicSlug, audience }) => ({
    slug,
    title,
    summary,
    topicSlug,
    topicTitle: topicTitle.get(topicSlug) ?? topicSlug,
    audience,
  }));
}

/** What the search dialog shows before anything is typed: the most recently updated articles. */
export async function getSearchSuggestions(limit = 5): Promise<SearchResult[]> {
  const [recent, topics] = await Promise.all([getRecentArticles(limit), getAllTopics()]);
  const topicTitle = new Map(topics.map((t) => [t.slug, t.title]));
  return recent.map(({ slug, title, summary, topicSlug, audience }) => ({
    slug,
    title,
    summary,
    topicSlug,
    topicTitle: topicTitle.get(topicSlug) ?? topicSlug,
    audience,
  }));
}
