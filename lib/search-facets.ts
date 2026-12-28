// The results page's "Refine results" choices: the Audience and Topic filters, with how many of the
// search's results each would list, and the addresses that choose them. No server imports, so the
// page, its client components and the tests all use it.

import { audienceFilters, matchesAudienceFilter, type ArticleAudience, type AudienceFilter } from "@/lib/article-audience";
import { inferSearchAudience, searchPageHref, type SearchedAudience } from "@/lib/search-audience";

/** A topic as the Topic filter needs it: lib/data/topics.ts's Topic, or the part of it used here. */
export type FacetTopic = { slug: string; title: string; icon: string; parentSlug: string | null };

/** The Topic filter's address value, from ?topic=: the first one given, or null for none. */
export function parseTopicParam(raw: string | string[] | null | undefined): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value ? value : null;
}

/**
 * The top-level topic that ?topic= names, or null for every topic when it names none or a topic
 * that doesn't exist. A subtopic's slug names its topic: the filter's choices are the top-level
 * topics, as on the Topics page, and each takes in its subtopics' guides.
 */
export function resolveTopicFilter<T extends FacetTopic>(slug: string | null, topics: readonly T[]): T | null {
  if (!slug) return null;
  const named = topics.find((topic) => topic.slug === slug);
  if (!named) return null;
  if (named.parentSlug === null) return named;
  return topics.find((topic) => topic.slug === named.parentSlug && topic.parentSlug === null) ?? null;
}

/** The slugs a topic filter searches: the topic's own and its subtopics'. */
export function topicFilterSlugs(topic: FacetTopic, topics: readonly FacetTopic[]): string[] {
  return [topic.slug, ...topics.filter((other) => other.parentSlug === topic.slug).map((sub) => sub.slug)];
}

export type TopicFacet = { slug: string; title: string; icon: string; count: number };

/**
 * How many of the results are listed under each top-level topic, counting a subtopic's guides in
 * its topic and each guide once per topic, in the topics' display order. Only topics with results
 * are listed, and the chosen one, which shows 0 when nothing in it matches. A guide can be under
 * more than one topic, so the counts can add up to more than the results.
 *
 * The chosen topic shows `chosenCount` when given: how many results the page lists for it, from its
 * own search. Counted from `results` (the first results of the search in every topic), it would
 * show fewer whenever that search found more than it counts and the topic's matches rank low.
 */
export function topicFacets(
  results: readonly { slug: string }[],
  memberships: readonly { articleSlug: string; topicSlug: string }[],
  topics: readonly FacetTopic[],
  chosen: string | null = null,
  chosenCount?: number,
): TopicFacet[] {
  const bySlug = new Map(topics.map((topic) => [topic.slug, topic]));
  const listed = new Set(results.map((result) => result.slug));
  const guidesByTopic = new Map<string, Set<string>>();
  for (const { articleSlug, topicSlug } of memberships) {
    const topic = bySlug.get(topicSlug);
    if (!topic || !listed.has(articleSlug)) continue;
    const top = topic.parentSlug === null ? topic.slug : topic.parentSlug;
    if (!bySlug.has(top)) continue;
    const guides = guidesByTopic.get(top) ?? new Set<string>();
    guides.add(articleSlug);
    guidesByTopic.set(top, guides);
  }
  return topics
    .filter((topic) => topic.parentSlug === null && (guidesByTopic.has(topic.slug) || topic.slug === chosen))
    .map(({ slug, title, icon }) => ({
      slug,
      title,
      icon,
      count: slug === chosen && chosenCount !== undefined ? chosenCount : guidesByTopic.get(slug)?.size ?? 0,
    }));
}

export type AudienceFacet = { value: AudienceFilter; label: string; count: number };

/**
 * The Audience filter's choices, each with how many results it lists. `selected` is the choice
 * shown as chosen, and lists what the page lists, `shownCount`. The others are counted from
 * `everyAudience`, the same search for every audience (and the same topic): each choice lists
 * the guides for everyone and for its group.
 */
export function audienceFacets(
  selected: AudienceFilter,
  shownCount: number,
  everyAudience: readonly { audience?: ArticleAudience }[],
): AudienceFacet[] {
  return audienceFilters.map(({ value, label }) => ({
    value,
    label,
    count: value === selected ? shownCount : everyAudience.filter((guide) => matchesAudienceFilter(guide.audience, value)).length,
  }));
}

/**
 * The Audience choice shown as chosen: the filter in the address, or, when there is none and the
 * search picked an audience from its words, that audience, whose guides the page then lists (and
 * none only for the other group). Otherwise All.
 */
export function selectedAudience(chosen: AudienceFilter | null, inferred: SearchedAudience | null): AudienceFilter {
  if (chosen) return chosen;
  if (inferred) return inferred === "students" ? "students" : "faculty-staff";
  return "all";
}

/**
 * The results page's address for a search with filters. The Audience choice is kept in the address
 * as the search page reads it (searchPageHref): null leaves the audience to the search's words.
 */
export function refinedSearchHref(query: string, audience: AudienceFilter | null, topic: string | null) {
  const href = searchPageHref(query, audience);
  if (!topic) return href;
  return `${href}${href.includes("?") ? "&" : "?"}${new URLSearchParams({ topic })}`;
}

/**
 * The address an Audience choice leads to, keeping the search and the topic. All searches every
 * audience: with ?audience=all when the search's words would pick one, so it doesn't, and
 * otherwise with no filter at all, as before any choice.
 */
export function audienceChoiceHref(query: string, choice: AudienceFilter, topic: string | null) {
  const audience = choice === "all" ? (inferSearchAudience(query) ? "all" : null) : choice;
  return refinedSearchHref(query, audience, topic);
}

/** The address a Topic choice leads to (null for every topic), keeping the search and the Audience filter in the address. */
export function topicChoiceHref(query: string, audience: AudienceFilter | null, topic: string | null) {
  return refinedSearchHref(query, audience, topic);
}

/** How many filters are narrowing the results, for the phone's Filters button: the Audience choice other than All, and a topic. */
export function activeFilterCount(audience: AudienceFilter, topic: string | null) {
  return (audience === "all" ? 0 : 1) + (topic ? 1 : 0);
}
