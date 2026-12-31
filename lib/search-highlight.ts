// Which words of a search result to mark as matching the search, for the results page and the
// search dialog. It works on plain text and returns plain text parts: the pages render each matched
// part as a <mark> element, so a guide's title or summary is never parsed as HTML, whatever it
// holds. No server imports, so the dialog in the browser uses it too.

import { normalizeSearchTerm } from "@/lib/search-synonyms";

/** A run of text, and whether it matches a word of the search. */
export type HighlightPart = { text: string; match: boolean };

/**
 * The words full-text search ignores: PostgreSQL's English stop words, which the 'english'
 * configuration drops from a search. Marked, they would mark the start of half the words in a
 * summary: "to" in "tool", "in" in "install", "this" in "think".
 */
const ignored = new Set([
  "a", "about", "above", "after", "again", "against", "all", "am", "an", "and", "any", "are", "as",
  "at", "be", "because", "been", "before", "being", "below", "between", "both", "but", "by", "can",
  "did", "do", "does", "doing", "don", "down", "during", "each", "few", "for", "from", "further",
  "had", "has", "have", "having", "he", "her", "here", "hers", "herself", "him", "himself", "his",
  "how", "i", "if", "in", "into", "is", "it", "its", "itself", "just", "me", "more", "most", "my",
  "myself", "no", "nor", "not", "now", "of", "off", "on", "once", "only", "or", "other", "our",
  "ours", "ourselves", "out", "over", "own", "s", "same", "she", "should", "so", "some", "such", "t",
  "than", "that", "the", "their", "theirs", "them", "themselves", "then", "there", "these", "they",
  "this", "those", "through", "to", "too", "under", "until", "up", "very", "was", "we", "were",
  "what", "when", "where", "which", "while", "who", "whom", "why", "will", "with", "you", "your",
  "yours", "yourself", "yourselves",
]);

/** Consonants doubled before -ing and -ed: "mapping", "setting", "logged". */
const doubling = /([bdgmnprt])\1$/;

/**
 * The plain words a typed word may be a form of, besides itself, so "passwords" also marks
 * "password", "files" marks "file" and "printing" marks "print", as full-text search finds them.
 * Only real endings come off: "files" is "file", not "fil", and "this", "bus" and "status" keep
 * their "s". A stem must keep at least three letters. An -ing or -ed word may have lost an "e"
 * ("updating" is "update"), so both are tried.
 */
function baseWords(word: string): string[] {
  const bases = [word];
  const keep = (stem: string) => stem.length >= 3;
  if (/ies$/.test(word) && keep(word.slice(0, -3))) bases.push(`${word.slice(0, -3)}y`);
  else if (/(?:s|x|z|ch|sh)es$/.test(word) && keep(word.slice(0, -2))) bases.push(word.slice(0, -2));
  else if (/[^siu']s$/.test(word) && keep(word.slice(0, -1))) bases.push(word.slice(0, -1));
  else if (/ied$/.test(word) && keep(word.slice(0, -3))) bases.push(`${word.slice(0, -3)}y`);
  else {
    const ending = /(?:ing|ed)$/.exec(word)?.[0];
    const stem = ending ? word.slice(0, -ending.length) : "";
    if (ending && keep(stem)) {
      if (doubling.test(stem)) bases.push(stem.slice(0, -1));
      else bases.push(stem, `${stem}e`);
    }
  }
  return bases;
}

/**
 * The text with every regular expression operator escaped, so it matches only itself. Also used by
 * the server's prefix search (lib/data/search.ts): these characters are operators in PostgreSQL's
 * regular expressions too, and a backslash before one makes it literal there as well.
 */
export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A pattern for a plain word and its usual forms, as whole words: "file" for file, files, filed,
 * filing and filer, but not "filter"; "policy" for policies; "map" for maps, mapped and mapping.
 */
function formsPattern(base: string): string {
  if (base.length >= 4 && base.endsWith("e")) {
    return `${escapeRegex(base.slice(0, -1))}(?:e|es|ed|ing|er|ers)`;
  }
  if (base.length >= 4 && /[^aeiou]y$/.test(base)) {
    return `${escapeRegex(base.slice(0, -1))}(?:y|ies|ied|ying|ier)`;
  }
  const last = base.at(-1)!;
  const doubled = /[bdgmnprt]/.test(last) ? `(?:${escapeRegex(last)})?` : "";
  return `${escapeRegex(base)}${doubled}(?:s|es|ed|ing|er|ers)?`;
}

/**
 * The words of a search to mark, lower case, longest first. Words and phrases excluded with "-"
 * are left out, as are the words search ignores; the words of a quoted phrase are marked one by
 * one. Each word as normalizeSearchTerm() leaves it, so "Wi-Fi," marks "wi-fi".
 */
export function highlightTerms(query: string): string[] {
  const terms = new Set<string>();
  // Quoted phrases, kept whole for now so a "-" before one excludes all of it.
  const tokens = query.replace(/[“”＂]/g, '"').match(/-*"[^"]*"?|\S+/g) ?? [];
  // As search reads it, a "-" on its own excludes what follows it: "vpn - wifi" leaves out "wifi".
  let carried = "";
  for (const raw of tokens) {
    if (/^-+$/.test(raw)) {
      carried += raw;
      continue;
    }
    const token = carried + raw;
    carried = "";
    const dashes = /^-*/.exec(token)![0].length;
    if (dashes % 2 === 1) continue;
    for (const word of normalizeSearchTerm(token.slice(dashes)).split(" ")) {
      if (word && !ignored.has(word)) terms.add(word);
    }
  }
  return [...terms].sort((a, b) => b.length - a.length || a.localeCompare(b));
}

const notLetter = "(?<![\\p{L}\\p{N}])";
const wordEnd = "(?![\\p{L}\\p{N}])";

/**
 * The text in parts, with each part that matches a word of the search marked. Two kinds of match,
 * both only at the start of a word:
 *  - a whole word that is a form of a searched word, as full-text search finds it: "passwords"
 *    marks "password", "updates" marks "Update" and "Updated", "printing" marks "printer";
 *  - the typed word as the start of a longer one, as the prefix search matches half-typed words:
 *    "pass" marks "pass" in "password".
 * So "files" marks "file" but nothing in "filter", and "print" nothing in "reprint". Case doesn't
 * matter. Joined back together, the parts are the text unchanged.
 */
export function highlightParts(text: string, query: string): HighlightPart[] {
  const terms = highlightTerms(query);
  if (!text) return [];
  if (terms.length === 0) return [{ text, match: false }];
  const forms = [...new Set(terms.flatMap(baseWords))].map((base) => `${formsPattern(base)}${wordEnd}`);
  // Whole words first, so a form takes the whole word before a typed word marks only its start.
  const alternatives = [...forms, ...terms.map(escapeRegex)];
  // The lookbehind isn't captured, so split() puts the matches at the odd indexes.
  const pattern = new RegExp(`${notLetter}(${alternatives.join("|")})`, "giu");
  return text.split(pattern)
    .map((part, index) => ({ text: part, match: index % 2 === 1 }))
    .filter((part) => part.text !== "");
}
