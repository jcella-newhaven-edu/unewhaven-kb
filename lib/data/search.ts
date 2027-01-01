import "server-only";
import { unstable_rethrow } from "next/navigation";
import { audiencesForFilter, type ArticleAudience, type AudienceFilter } from "@/lib/article-audience";
import { queryRows } from "@/lib/postgres";
import { getRecentArticles, type Article } from "@/lib/data/articles";
import { getSearchSynonymGroups } from "@/lib/data/search-synonyms";
import { getAllTopics } from "@/lib/data/topics";
import { defaultTopicIcon } from "@/lib/topic-icons";
import { inferSearchAudience, onlyExclusions, type SearchedAudience } from "@/lib/search-audience";
import { escapeRegex } from "@/lib/search-highlight";
import { synonymQuery, synonymSearchTerms } from "@/lib/search-synonyms";
import { throttledLog } from "@/lib/throttled-log";

export type SearchResult = {
  slug: string;
  title: string;
  summary: string;
  topicSlug: string;
  topicTitle: string;
  /** The primary topic's icon name (lib/topic-icons.ts). */
  topicIcon: string;
  audience: ArticleAudience;
};

export const FULL_SEARCH_RESULT_LIMIT = 50;
const MAX_QUERY_LENGTH = 100;
const fields = 'slug, title, summary, topic_slug AS "topicSlug", audience';

type Hit = Pick<Article, "slug" | "title" | "summary" | "topicSlug" | "audience">;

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

/**
 * The topics to search, or null for every one: the Topic filter on the results page, as a topic's
 * slug and its subtopics' (topicFilterSlugs() in lib/search-facets.ts). A guide listed under any of
 * them, as its primary topic or another, is searched.
 */
type SearchTopics = readonly string[] | null;

/** Where a search looks: the audiences and topics it is narrowed to, null for every one. */
type Scope = { audiences: Audiences; topics: SearchTopics };

// The SQL that narrows a search to its scope, with the audiences in parameter $a and the topics in $t.
const inScope = (a: number, t: number) =>
  `($${a}::text[] IS NULL OR audience = ANY($${a}::text[]))
   AND ($${t}::text[] IS NULL OR slug IN (SELECT article_slug FROM article_topic_memberships WHERE topic_slug = ANY($${t}::text[])))`;

function textSearch(query: string, limit: number, scope: Scope, excludeSlugs: string[] = []) {
  return queryRows<Hit>(
    `WITH search_terms AS (SELECT websearch_to_tsquery('english', $1) AS terms)
     SELECT ${fields} FROM articles CROSS JOIN search_terms
     WHERE published AND search_document @@ terms AND slug <> ALL($3::text[])
       AND ${inScope(4, 5)}
     ORDER BY ts_rank(search_document, terms) DESC, title, slug LIMIT $2`,
    [query, limit, excludeSlugs, scope.audiences, scope.topics],
  );
}

// Articles whose title or summary has a word starting with each of `words`, in title order.
function prefixSearch(words: string[], limit: number, scope: Scope) {
  return queryRows<Hit>(
    `SELECT ${fields} FROM articles WHERE published AND ${inScope(3, 4)} AND NOT EXISTS (
       SELECT 1 FROM unnest($1::text[]) AS prefixes(pattern)
       WHERE title !~* pattern AND summary !~* pattern
     ) ORDER BY title, slug LIMIT $2`,
    [words.map((word) => `(^|[^[:alnum:]])${escapeRegex(word)}`), limit, scope.audiences, scope.topics],
  );
}

/** The search text as it is searched: no NULs, single spaces, at most 100 characters. */
export function normalizeSearchQuery(rawQuery: string): string {
  return rawQuery.replaceAll("\0", " ").replace(/\s+/g, " ").trim()
    .slice(0, MAX_QUERY_LENGTH).trimEnd().toWellFormed();
}

/** How a query is searched: its full-text query, its words for the prefix search and for synonyms. */
type QueryPlan = { text: string; words: string[]; advanced: boolean };

function planQuery(query: string): QueryPlan {
  const words = query.split(/\s+/);
  // Match any ordinary term, while keeping quoted phrases and exclusions intact.
  const advanced = /"|(^|\s)-/.test(query);
  return { text: advanced ? query : words.join(" OR "), words, advanced };
}

/**
 * Published articles matching a query plan, best first: full-text matches, then prefix matches
 * (left out with `prefixes: false`), then, when those are fewer than `limit`, the synonym groups'
 * matches. Searches with quotes or a leading "-" are taken as typed: no prefixes or synonyms.
 */
async function matchArticles(plan: QueryPlan, limit: number, scope: Scope, prefixes = true): Promise<Hit[]> {
  const [textHits, prefixHits] = await Promise.all([
    textSearch(plan.text, limit, scope),
    plan.advanced || !prefixes ? [] : prefixSearch(plan.words, limit, scope),
  ]);
  // Whole-word matches first (they're ranked), then prefix matches not already included.
  const merged = unique([...textHits, ...prefixHits]).slice(0, limit);
  const synonyms = !plan.advanced && merged.length < limit ? await synonymTerms(plan.words) : "";
  if (synonyms) merged.push(...await textSearch(synonyms, limit - merged.length, scope, merged.map((hit) => hit.slug)));
  return merged;
}

/** The hits with each article only at its first place. */
function unique(hits: Hit[]) {
  const seen = new Set<string>();
  return hits.filter((hit) => !seen.has(hit.slug) && seen.add(hit.slug));
}

// Every published guide tagged for one audience, in title order: a search that is just "student".
// `excluded` are the words and phrases typed after "-", as in "student -vpn"; guides with any of
// them are left out. If they are all words search ignores ("-the"), none is left out.
// `topics` narrows them to the Topic filter's topics.
function taggedArticles(audience: SearchedAudience, limit: number, excluded: string[], topics: SearchTopics) {
  return queryRows<Hit>(
    `SELECT ${fields} FROM articles
     WHERE published AND ${inScope(1, 4)}
       AND ($3 = '' OR NOT search_document @@ websearch_to_tsquery('english', $3))
     ORDER BY title, slug LIMIT $2`,
    [[audience], limit, excluded.join(" OR "), topics],
  );
}

/** Whether the plain search, with only these audiences (and the topics), finds any guide. */
async function anyMatch(plan: QueryPlan, audiences: ArticleAudience[], topics: SearchTopics) {
  return (await matchArticles(plan, 1, { audiences, topics })).length > 0;
}

/** The search text with curly quotes straight, as both searches read it. */
function searchedText(rawQuery: string) {
  return normalizeSearchQuery(rawQuery).replace(/[“”＂]/g, '"');
}

type Topics = Awaited<ReturnType<typeof getAllTopics>>;

function withTopics(hits: Hit[], topics: Topics): SearchResult[] {
  const bySlug = new Map(topics.map((t) => [t.slug, t]));
  return hits.map(({ slug, title, summary, topicSlug, audience }) => ({
    slug,
    title,
    summary,
    topicSlug,
    topicTitle: bySlug.get(topicSlug)?.title ?? topicSlug,
    topicIcon: bySlug.get(topicSlug)?.icon ?? defaultTopicIcon,
    audience,
  }));
}

/**
 * Published articles matching a search, best first, as typed: no audience is picked from its
 * words. Two searches are combined:
 *  1. Full-text search across the title, search keywords, summary and body, with title and keyword
 *     matches weighted highest.
 *  2. Word prefixes in the title or summary, so half-typed words match while typing:
 *     "reset pass" finds "Reset your password".
 *
 * When those find fewer than `limit`, the words' synonym groups are searched for the rest.
 *
 * A search of only exclusions, such as "-vpn" or "the -vpn" (onlyExclusions() in
 * lib/search-audience.ts), finds nothing, rather than every guide without the excluded words.
 *
 * `audience` narrows the results as the Audience filter does: Students leaves out guides for faculty
 * and staff only, and the other way round. `topics` narrows them to the Topic filter's topics. Both
 * are applied in the queries, so a narrowed search still finds up to `limit` guides.
 *
 * Search insights use this, unfiltered, to decide whether a search found nothing. Readers' searches
 * go through searchGuides(), which also reads audience words.
 *
 * Not cached: each query anyone types would get its own entry in the in-memory cache and push
 * out article and topic data. The topic list and the synonym groups it reads are cached. The
 * search dialog's requests (/api/search) and the results page (/search) are rate-limited at the
 * reverse proxy.
 */
export async function searchArticles(
  rawQuery: string,
  limit = 8,
  audience: AudienceFilter = "all",
  topics: SearchTopics = null,
): Promise<SearchResult[]> {
  const query = searchedText(rawQuery);
  if (!query || onlyExclusions(query)) return [];
  const [hits, allTopics] = await Promise.all([
    matchArticles(planQuery(query), limit, { audiences: audiencesForFilter(audience), topics }),
    getAllTopics(),
  ]);
  return withTopics(hits, allTopics);
}

export type GuideSearch = {
  results: SearchResult[];
  /** The audience picked from the search's words, whose guides come first; null when none was. */
  inferredAudience: SearchedAudience | null;
  /**
   * Whether guides tagged for the picked audience that the plain search finds were left out, as
   * for "faculty zzz": none matches "zzz", so the faculty guides that say "faculty" aren't
   * listed. Looked up only when no tagged guide is listed; false otherwise.
   */
  taggedLeftOut: boolean;
  /** Whether the plain search finds guides only for the other audience. Looked up only when nothing is listed. */
  otherLeftOut: boolean;
};

/**
 * A reader's search, in the search dialog and on the results page. `audience` is the Audience
 * filter chosen on the results page, or null when none was. `topics` is the Topic filter's topics,
 * or null for every topic; it narrows every part of the search below, the audience's tiers and the
 * lookups of what was left out included, so those are said of the chosen topic.
 *
 * A chosen filter, "all" included, searches as searchArticles() does. With none, a search whose
 * words name one audience (lib/search-audience.ts), such as "student" or "staff email", picks that
 * audience: guides only for the other one are left out, as the filter would, and the results
 * come in two tiers, each in the usual order:
 *  1. Guides tagged for that audience matching the rest of the search ("email"). When nothing
 *     else was typed, every published guide tagged for it, in title order. Words excluded with
 *     "-" don't count as something else: "student -vpn" lists every guide tagged for students
 *     without "vpn", not every guide without it.
 *  2. Guides for everyone matching the rest of the search, then those matching only the whole
 *     search, so a guide for everyone that mentions students is found too, after the ones about
 *     email. When nothing else was typed, the guides for everyone that match the word itself, not
 *     every guide for everyone.
 *
 * The audience words are taken out before synonyms are looked up, so the first tier's synonyms
 * are the rest's. The second tier also looks up the whole search's, so a synonym group with an
 * audience word in it, such as "student, learner", still finds guides for everyone that say
 * "learner". A guide is listed once, and the first tier comes first in full: the second fills
 * what `limit` leaves.
 *
 * The searches run at once: the same few queries as searchArticles() for each part, all limited,
 * and one for a bare audience word. When no tagged guide is listed, or nothing at all, one or two
 * more searches limited to a single guide find out what was left out, so the results page and
 * the dialog say it truthfully (audienceSearchNotice() in lib/search-audience.ts). Not cached,
 * for the same reasons.
 */
export async function searchGuides(
  rawQuery: string,
  limit = 8,
  audience: AudienceFilter | null = null,
  topics: SearchTopics = null,
): Promise<GuideSearch> {
  const query = searchedText(rawQuery);
  const inferred = audience === null && query ? inferSearchAudience(query) : null;
  if (!inferred) {
    return { results: await searchArticles(query, limit, audience ?? "all", topics), inferredAudience: null, taggedLeftOut: false, otherLeftOut: false };
  }

  const whole = planQuery(query);
  const rest = inferred.rest ? planQuery(inferred.rest) : null;
  const tier = (audience: ArticleAudience): Scope => ({ audiences: [audience], topics });
  const [tagged, everyoneRest, everyoneWhole, allTopics] = await Promise.all([
    rest ? matchArticles(rest, limit, tier(inferred.audience)) : taggedArticles(inferred.audience, limit, inferred.excluded, topics),
    rest ? matchArticles(rest, limit, tier("everyone")) : [],
    // The whole search's prefixes are the rest's and more, so they would add nothing.
    matchArticles(whole, limit, tier("everyone"), !rest),
    getAllTopics(),
  ]);
  const hits = [...tagged, ...unique([...everyoneRest, ...everyoneWhole])].slice(0, limit);
  // A bare word lists every tagged guide the plain search could find, so it leaves none out.
  const other: SearchedAudience = inferred.audience === "students" ? "faculty_staff" : "students";
  const [taggedLeftOut, otherLeftOut] = await Promise.all([
    tagged.length === 0 && rest !== null && anyMatch(whole, [inferred.audience], topics),
    hits.length === 0 && anyMatch(whole, [other], topics),
  ]);
  return { results: withTopics(hits, allTopics), inferredAudience: inferred.audience, taggedLeftOut, otherLeftOut };
}

/** A guide's place under a topic: each topic it is listed under, its primary topic included. */
type TopicMembership = { articleSlug: string; topicSlug: string };

/**
 * Every topic the given guides are listed under, for the results page's Topic counts. One query
 * for the whole page of results. Not cached, like the searches it follows.
 */
export async function getTopicMemberships(slugs: readonly string[]): Promise<TopicMembership[]> {
  if (slugs.length === 0) return [];
  return queryRows<TopicMembership>(
    `SELECT article_slug AS "articleSlug", topic_slug AS "topicSlug"
     FROM article_topic_memberships WHERE article_slug = ANY($1::text[])`,
    [slugs],
  );
}

/** What the search dialog shows before anything is typed: the most recently updated articles. */
export async function getSearchSuggestions(limit = 5): Promise<SearchResult[]> {
  const [recent, topics] = await Promise.all([getRecentArticles(limit), getAllTopics()]);
  return withTopics(recent, topics);
}
