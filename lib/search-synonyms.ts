// Search synonym groups: how their terms are normalized and checked, and which terms a search adds
// for them. Shared by search, the admin pages and their server actions, so it must stay free of
// server-only imports.

export const SYNONYM_TERMS_MIN = 2;
export const SYNONYM_TERMS_MAX = 10;
export const SYNONYM_TERM_MAX_LENGTH = 40;
/** At most this many groups, so the list search reads stays small. */
export const SYNONYM_GROUPS_MAX = 200;
/** A search adds at most this many synonym terms, however many groups its words are in. */
const SEARCH_TERMS_MAX = 50;

const edgePunctuation = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;

/**
 * A search word or synonym term as it is matched: NFKC, lower case, every dash as "-", curly
 * apostrophes straight, quotes and control characters as spaces, each word's leading and trailing
 * punctuation removed, and single spaces between words. "Wi‑Fi," becomes "wi-fi".
 */
export function normalizeSearchTerm(raw: string): string {
  return raw.toWellFormed().normalize("NFKC").toLowerCase()
    .replace(/\p{C}/gu, " ")
    .replace(/\p{Dash_Punctuation}/gu, "-")
    .replace(/[‘’ʼ]/g, "'")
    .split(/[\s"“”„«»]+/u)
    .map((word) => word.replace(edgePunctuation, ""))
    .filter(Boolean)
    .join(" ");
}

// Words match with their dashes taken out, so "wi-fi" in a search matches the term "wifi" and the
// other way round.
function matchKeys(normalized: string) {
  return normalized.split(" ").filter(Boolean).map((word) => word.replaceAll("-", ""));
}

export type SynonymTermsResult = { terms: string[] } | { error: string };

/** The form's text as terms: separated by commas or new lines, normalized, empty ones dropped, repeats kept once. */
export function splitSynonymTerms(raw: string): string[] {
  return [...new Set(raw.split(/[,\n]/).map(normalizeSearchTerm).filter(Boolean))];
}

/**
 * The terms of a group from the form's text: separated by commas or new lines, each normalized
 * like a search, empty ones dropped and repeats kept once. A group needs SYNONYM_TERMS_MIN to
 * SYNONYM_TERMS_MAX terms of at most SYNONYM_TERM_MAX_LENGTH characters.
 */
export function parseSynonymTerms(raw: string): SynonymTermsResult {
  if (raw.length > 2000) return { error: `Use up to ${SYNONYM_TERMS_MAX} terms of up to ${SYNONYM_TERM_MAX_LENGTH} characters each.` };
  const terms = splitSynonymTerms(raw);
  const tooLong = terms.find((term) => term.length > SYNONYM_TERM_MAX_LENGTH);
  if (tooLong) {
    return { error: `Keep each term to ${SYNONYM_TERM_MAX_LENGTH} characters or fewer. Shorten “${tooLong.slice(0, SYNONYM_TERM_MAX_LENGTH)}…”.` };
  }
  if (terms.length < SYNONYM_TERMS_MIN) {
    return { error: `Enter at least ${SYNONYM_TERMS_MIN} different terms, separated by commas.` };
  }
  if (terms.length > SYNONYM_TERMS_MAX) {
    return { error: `Use at most ${SYNONYM_TERMS_MAX} terms in a group. Split the rest into another group.` };
  }
  return { terms };
}

/**
 * The terms of every group that one of the search's words, or a run of them, is a term of. The
 * search's own words are included; the caller leaves out results it already has.
 */
export function synonymSearchTerms(words: string[], groups: readonly (readonly string[])[]): string[] {
  const keys = matchKeys(words.map(normalizeSearchTerm).join(" "));
  if (!keys.length) return [];
  const appears = (term: string) => {
    const wanted = matchKeys(term);
    return wanted.length > 0 && keys.some((_, start) => wanted.every((key, offset) => keys[start + offset] === key));
  };
  const terms = new Set<string>();
  for (const group of groups) {
    if (group.some(appears)) for (const term of group) terms.add(term);
  }
  return [...terms].slice(0, SEARCH_TERMS_MAX);
}

/**
 * The terms as a websearch_to_tsquery() query matching any of them. Each is quoted, so a term of
 * several words is searched as a phrase and none can act as an operator such as "or" or "-".
 * Normalized terms hold no quotes.
 */
export function synonymQuery(terms: string[]) {
  return terms.map((term) => `"${term}"`).join(" OR ");
}

/**
 * A term passed in a link, such as Search insights' Add as synonym: normalized, or null if it is
 * missing, empty or too long to be a term.
 */
export function linkedSynonymTerm(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 200) return null;
  const term = normalizeSearchTerm(value);
  return term && term.length <= SYNONYM_TERM_MAX_LENGTH ? term : null;
}
