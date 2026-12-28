// Audience words in a search. Someone who types "student" or "staff email" is looking for guides
// for that group, so search lists the guides tagged for it first, then the guides for everyone,
// and leaves out the guides only for the other group (lib/data/search.ts). This module decides
// when a search names an audience. It has no server imports, so the search dialog, the results
// page and the database code all use it.

import type { ArticleAudience, AudienceFilter } from "@/lib/article-audience";
import { normalizeSearchTerm } from "@/lib/search-synonyms";

/** An audience a search can name: every audience but "everyone". */
export type SearchedAudience = Exclude<ArticleAudience, "everyone">;

/**
 * The words that name an audience, as normalizeSearchTerm() leaves them: lower case, curly
 * apostrophes straight, dashes as "-", punctuation around the word removed. That last step turns
 * the plural possessives ("students'", "employees'") into the plurals.
 *
 * Only whole words count, so "staffing", "studentship" and "student-worker" are ordinary search
 * words. "faculty-staff" and "faculty/staff" are one word each; "faculty and staff" and
 * "staff & faculty" are two audience words joined by "and" or "&", which is dropped with them.
 */
const audienceWords: ReadonlyMap<string, SearchedAudience> = new Map([
  ["student", "students"],
  ["students", "students"],
  ["student's", "students"],
  ["faculty", "faculty_staff"],
  ["faculty's", "faculty_staff"],
  ["staff", "faculty_staff"],
  ["staff's", "faculty_staff"],
  ["employee", "faculty_staff"],
  ["employees", "faculty_staff"],
  ["employee's", "faculty_staff"],
  ["faculty-staff", "faculty_staff"],
  ["faculty/staff", "faculty_staff"],
]);

/** The words that join two audience words, as in "faculty and staff". */
const joiners = new Set(["and", "&"]);

/**
 * Words that say nothing on their own next to an audience word. When they are all that is left,
 * as in "for students" or "faculty and staff only", the search is just the audience.
 */
const fillers = new Set(["a", "all", "an", "and", "&", "as", "by", "for", "of", "only", "or", "the", "to"]);

export type InferredSearchAudience = {
  audience: SearchedAudience;
  /** The search without its audience words, or "" when nothing else was typed. */
  rest: string;
};

type Token = { text: string; quoted: boolean };

// The search split into words, with each quoted phrase kept whole, quotes and all. A quote left
// open runs to the end, as it does for websearch_to_tsquery().
function tokenize(query: string): Token[] {
  const tokens: Token[] = [];
  const parts = query.replace(/[“”＂]/g, '"').split('"');
  parts.forEach((part, index) => {
    if (index % 2 === 1) {
      tokens.push({ text: `"${part}${index < parts.length - 1 ? '"' : ""}`, quoted: true });
    } else {
      for (const word of part.split(/\s+/)) if (word) tokens.push({ text: word, quoted: false });
    }
  });
  return tokens;
}

/** The audience a word names, if it is an audience word outside quotes and not excluded with "-". */
function wordAudience(token: Token): SearchedAudience | undefined {
  if (token.quoted || token.text.startsWith("-")) return undefined;
  return audienceWords.get(normalizeSearchTerm(token.text));
}

/**
 * The audience a search names, and the search without its audience words; null when it names
 * none, or both. Words in a quoted phrase are part of the phrase, and a word after "-" is
 * excluded, so neither counts: `"student loan"` and `vpn -staff` name no audience, while
 * `student "wifi password"` names students and leaves `"wifi password"`.
 */
export function inferSearchAudience(query: string): InferredSearchAudience | null {
  const tokens = tokenize(query);
  const audiences = tokens.map(wordAudience);
  const named = new Set(audiences.filter((audience) => audience !== undefined));
  if (named.size !== 1) return null;
  const [audience] = named;

  const kept = tokens.filter((token, index) => {
    if (audiences[index]) return false;
    // "and" or "&" between two audience words goes with them.
    const joined = !token.quoted && joiners.has(normalizeSearchTerm(token.text) || token.text);
    return !(joined && audiences[index - 1] && audiences[index + 1]);
  });
  const onlyFillers = kept.every((token) => {
    if (token.quoted) return false;
    const word = normalizeSearchTerm(token.text);
    return !word || fillers.has(word);
  });
  return { audience, rest: onlyFillers ? "" : kept.map((token) => token.text).join(" ") };
}

/** "students" or "faculty and staff", as the results page and the search dialog say it. */
export function searchedAudiencePhrase(audience: SearchedAudience) {
  return audience === "students" ? "students" : "faculty and staff";
}

/**
 * The results page's address for a search. `audience` is the Audience filter chosen, or null for
 * none, which lets the search pick an audience from its words. An explicit "all" is kept in the
 * address as ?audience=all, which searches every audience and picks none.
 */
export function searchPageHref(query: string, audience: AudienceFilter | null) {
  const params = new URLSearchParams(query ? { q: query } : {});
  if (audience) params.set("audience", audience);
  return params.size ? `/search?${params}` : "/search";
}

/**
 * The address of the same search for every audience: ?audience=all only when the search would
 * otherwise pick an audience from its words, so ordinary links stay as short as before.
 */
export function allAudiencesSearchHref(query: string) {
  return searchPageHref(query, inferSearchAudience(query) ? "all" : null);
}
