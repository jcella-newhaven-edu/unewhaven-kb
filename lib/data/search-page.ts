import "server-only";
import type { AudienceFilter } from "@/lib/article-audience";
import { FULL_SEARCH_RESULT_LIMIT, getTopicMemberships, searchGuides, type GuideSearch, type SearchResult } from "@/lib/data/search";
import { getAllTopics, type Topic } from "@/lib/data/topics";
import { inferSearchAudience } from "@/lib/search-audience";
import {
  audienceFacets,
  resolveTopicFilter,
  selectedAudience,
  topicFacets,
  topicFilterSlugs,
  type AudienceFacet,
  type TopicFacet,
} from "@/lib/search-facets";

export type SearchPageResults = Omit<GuideSearch, "results"> & {
  /** The results to list, at most FULL_SEARCH_RESULT_LIMIT. */
  shown: SearchResult[];
  /** Whether the search found more than it lists. */
  hasMore: boolean;
  /** The top-level topic the Topic filter is narrowed to, or null for every topic. */
  topic: Topic | null;
  /** The Audience choice shown as chosen (selectedAudience() in lib/search-facets.ts). */
  audience: AudienceFilter;
  audienceFacets: AudienceFacet[];
  topicFacets: TopicFacet[];
  /** How many results the search lists for every topic: the All topics count. */
  allTopicsCount: number;
  /**
   * Whether the counts are of only the first FULL_SEARCH_RESULT_LIMIT results, because a search
   * the counts come from found more.
   */
  countsCapped: boolean;
};

const LIMIT = FULL_SEARCH_RESULT_LIMIT;

/**
 * A search on the results page with its filters: the Audience filter chosen (null when none was,
 * so the search may pick an audience from its words) and the Topic filter's ?topic= value. The
 * filters narrow each other's counts, as filters usually do: the Topic counts are of the search
 * with its audience, and the Audience counts of the search in its topic.
 *
 * Up to three searches, at once, each limited to FULL_SEARCH_RESULT_LIMIT + 1 guides: the one
 * listed; the same without the topic, for the Topic counts, when a topic is chosen; and the same
 * for every audience, for the Audience counts, when the one listed isn't already. Then one query
 * for the topics of the guides counted. The counts are of at most FULL_SEARCH_RESULT_LIMIT guides
 * (countsCapped says when a search found more).
 *
 * A topic that doesn't exist is every topic. Search insights never see the filters: they record a
 * search that finds nothing from the search form (app/search/actions.ts), which sends no topic.
 */
export async function searchWithFilters(query: string, chosen: AudienceFilter | null, topicParam: string | null): Promise<SearchPageResults> {
  const topics = await getAllTopics();
  const topic = resolveTopicFilter(topicParam, topics);
  const topicSlugs = topic ? topicFilterSlugs(topic, topics) : null;

  const listed = searchGuides(query, LIMIT + 1, chosen, topicSlugs);
  // The listed search is already for every audience when "all" was chosen, or when none was and
  // the search's words name no audience.
  const forEveryAudience = chosen === "all" || (chosen === null && !inferSearchAudience(query));
  const [found, anyTopic, everyAudience] = await Promise.all([
    listed,
    topic ? searchGuides(query, LIMIT + 1, chosen, null) : listed,
    forEveryAudience ? listed : searchGuides(query, LIMIT + 1, "all", topicSlugs),
  ]);
  const audience = selectedAudience(chosen, found.inferredAudience);

  const counted = anyTopic.results.slice(0, LIMIT);
  const memberships = await getTopicMemberships(counted.map((result) => result.slug));
  const shown = found.results.slice(0, LIMIT);

  return {
    shown,
    hasMore: found.results.length > LIMIT,
    inferredAudience: found.inferredAudience,
    taggedLeftOut: found.taggedLeftOut,
    otherLeftOut: found.otherLeftOut,
    topic,
    audience,
    audienceFacets: audienceFacets(audience, shown.length, everyAudience.results.slice(0, LIMIT)),
    // The chosen topic's count is what's listed, as the chosen audience's is.
    topicFacets: topicFacets(counted, memberships, topics, topic?.slug ?? null, topic ? shown.length : undefined),
    allTopicsCount: counted.length,
    countsCapped: [found, anyTopic, everyAudience].some((search) => search.results.length > LIMIT),
  };
}
