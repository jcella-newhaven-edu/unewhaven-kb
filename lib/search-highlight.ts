// Which words of a search result to mark as matching the search, for the results page and the
// search dialog. It works on plain text and returns plain text parts: the pages render each matched
// part as a <mark> element, so a guide's title or summary is never parsed as HTML, whatever it
// holds. No server imports, so the dialog in the browser uses it too.

import { normalizeSearchTerm } from "@/lib/search-synonyms";

/** A run of text, and whether it matches a word of the search. */
export type HighlightPart = { text: string; match: boolean };

/**
 * Words that full-text search ignores and that would otherwise mark the start of half the words in
 * a summary: "to" in "tool", "in" in "install".
 */
const ignored = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "can", "do", "for", "from", "how", "i", "if", "in",
  "is", "it", "my", "no", "not", "of", "on", "or", "so", "the", "to", "up", "we", "what", "when",
  "where", "why", "with", "you", "your",
]);

/**
 * Endings taken off a typed word to also mark the plain word: "passwords" marks "password", as
 * full-text search finds it, and "printing" marks "print" (and "printer"). Only when at least three
 * letters are left, so "is" and "bus" stay as typed.
 */
const endings = ["ing", "es", "ed", "s"];

function stems(word: string) {
  const forms = [word];
  for (const ending of endings) {
    if (word.endsWith(ending) && word.length - ending.length >= 3) {
      forms.push(word.slice(0, -ending.length));
      break;
    }
  }
  return forms;
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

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
      if (!word || ignored.has(word)) continue;
      for (const form of stems(word)) terms.add(form);
    }
  }
  return [...terms].sort((a, b) => b.length - a.length || a.localeCompare(b));
}

/**
 * The text in parts, with each part that starts a word with one of the search's words marked as a
 * match. Only at the start of a word, as the prefix search matches, so "on" marks the start of
 * "online" but nothing in "Connect". Case doesn't matter. Joined back together, the parts are the
 * text unchanged.
 */
export function highlightParts(text: string, query: string): HighlightPart[] {
  const terms = highlightTerms(query);
  if (!text) return [];
  if (terms.length === 0) return [{ text, match: false }];
  // The lookbehind isn't captured, so split() puts the matches at the odd indexes.
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(${terms.map(escapeRegex).join("|")})`, "giu");
  return text.split(pattern)
    .map((part, index) => ({ text: part, match: index % 2 === 1 }))
    .filter((part) => part.text !== "");
}
