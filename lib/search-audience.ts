// Audience words in a search. Someone who types "student" or "staff email" is looking for guides
// for that group, so search lists the guides tagged for it first, then the guides for everyone,
// and leaves out the guides only for the other group (lib/data/search.ts). This module decides
// when a search names an audience, and when a search has nothing to look for but exclusions. It
// has no server imports, so the search dialog, the results page and the database code all use it.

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

type InferredSearchAudience = {
  audience: SearchedAudience;
  /**
   * The search without its audience words, or "" when nothing else was typed: when what is left
   * has no word to look for, only filler words and words excluded with "-".
   */
  rest: string;
  /**
   * When `rest` is "", the words and phrases excluded with "-", without it: `student -vpn
   * -"vpn client"` gives `vpn` and `"vpn client"`. A search of only exclusions would match every
   * guide without those words, so it is searched as the bare audience word with the guides that
   * have them left out. Empty whenever `rest` isn't "".
   */
  excluded: string[];
};

type Token = { text: string; quoted: boolean; excluded: boolean };

// The search split into words, with each quoted phrase kept whole, quotes and all. A quote left
// open runs to the end, as it does for websearch_to_tsquery(). As there, a "-" excludes the word
// or phrase after it even with spaces between ("vpn - wifi" leaves out "wifi"), so a "-" on its own
// is joined to what follows: `- "vpn client"` is one token, `-"vpn client"`. Two dashes cancel out.
function tokenize(query: string): Token[] {
  const tokens: Token[] = [];
  let dashes = "";
  const push = (text: string, quoted: boolean) => {
    const joined = dashes + text;
    dashes = "";
    const leading = /^-*/.exec(joined)![0].length;
    tokens.push({ text: joined, quoted, excluded: leading % 2 === 1 && joined.length > leading });
  };
  query.replace(/[“”＂]/g, '"').split('"').forEach((part, index, parts) => {
    if (index % 2 === 1) return push(`"${part}${index < parts.length - 1 ? '"' : ""}`, true);
    for (const word of part.split(/\s+/)) {
      if (/^-+$/.test(word)) dashes += word;
      else if (word) push(word, false);
    }
  });
  // A "-" at the very end excludes nothing.
  if (dashes) tokens.push({ text: dashes, quoted: false, excluded: false });
  return tokens;
}

/** The audience a word names, if it is an audience word outside quotes and not excluded with "-". */
function wordAudience(token: Token): SearchedAudience | undefined {
  if (token.quoted || token.text.startsWith("-")) return undefined;
  return audienceWords.get(normalizeSearchTerm(token.text));
}

/**
 * Whether a word gives a search something to look for: a quoted phrase, or a word that isn't
 * excluded with "-" and isn't a filler. The one rule for both the rest of an audience search
 * (inferSearchAudience()) and a search of only exclusions (onlyExclusions()).
 */
function looksForSomething(token: Token) {
  if (token.excluded) return false;
  if (token.quoted) return true;
  const word = normalizeSearchTerm(token.text.replace(/^-+/, ""));
  return Boolean(word) && !fillers.has(word);
}

/**
 * Whether a search is only exclusions: words or phrases excluded with "-", with nothing else to
 * look for but filler words, as in "-vpn", "the -vpn" or `-"vpn client"`. Full-text search would
 * match every guide without those words, so such a search finds no guides (searchArticles() in
 * lib/data/search.ts). A search with no exclusions is never one, even of only fillers: "the" and
 * "for" still match word beginnings while someone types "theme" or "forms".
 */
export function onlyExclusions(query: string) {
  const tokens = tokenize(query);
  return tokens.some((token) => token.excluded) && !tokens.some(looksForSomething);
}

/**
 * The audience a search names, and the search without its audience words; null when it names
 * none, or both. Words in a quoted phrase are part of the phrase, and a word after "-" is
 * excluded, so neither counts: `"student loan"` and `vpn -staff` name no audience, while
 * `student "wifi password"` names students and leaves `"wifi password"`. When only fillers and
 * exclusions are left, as in "student -vpn", the rest is "" and the exclusions are in `excluded`.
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
  if (kept.some(looksForSomething)) return { audience, rest: kept.map((token) => token.text).join(" "), excluded: [] };
  return { audience, rest: "", excluded: kept.filter((token) => token.excluded).map((token) => token.text.replace(/^-+/, "")) };
}

/** "students" or "faculty and staff", as the results page and the search dialog say it. */
export function searchedAudiencePhrase(audience: SearchedAudience) {
  return audience === "students" ? "students" : "faculty and staff";
}

/** What a search that picked an audience listed and left out, for the sentence saying why. */
export type AudienceSearchOutcome = {
  audience: SearchedAudience;
  /** The guides shown: those tagged for the audience (the first tier), then those for everyone. */
  shown: readonly { audience: ArticleAudience }[];
  /**
   * Whether guides tagged for the audience that the plain search finds were left out: those
   * matching only the audience word, when none matches the rest of the search. Only looked up
   * when no tagged guide is listed.
   */
  taggedLeftOut: boolean;
  /** Whether the plain search finds guides only for the other audience. Only looked up when nothing is listed. */
  otherLeftOut: boolean;
};

/**
 * Why a search that picked an audience lists what it lists, said from what it actually listed and
 * left out, or null when the audience changed nothing worth saying: nothing listed and nothing
 * left out. `brief` is the search dialog's shorter version, without the reason.
 */
export function audienceSearchNotice(outcome: AudienceSearchOutcome, brief = false): string | null {
  const { audience, shown, taggedLeftOut, otherLeftOut } = outcome;
  const tagged = shown.filter((guide) => guide.audience === audience).length;
  const everyone = shown.length - tagged;
  const named = searchedAudiencePhrase(audience);
  const other = searchedAudiencePhrase(audience === "students" ? "faculty_staff" : "students");
  const because = brief ? "." : `, because your search mentions ${named}.`;
  if (tagged > 0) {
    return everyone > 0 ? `Showing guides for ${named} first, then guides for everyone${because}` : `Showing guides for ${named}${because}`;
  }
  if (everyone > 0) {
    if (taggedLeftOut) return `Showing guides for everyone. Some matching guides were left out${because}`;
    return brief
      ? `No guides for ${named} match. Showing guides for everyone.`
      : `No guides for ${named} match, so these are guides for everyone. Guides only for ${other} are not shown${because}`;
  }
  if (taggedLeftOut) return `Some matching guides were left out${because}`;
  if (otherLeftOut) return `Guides only for ${other} were left out${because}`;
  return null;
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
