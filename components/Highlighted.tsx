import { highlightParts } from "@/lib/search-highlight";

/**
 * Text with the words that match a search marked, for search results on the results page and in
 * the search dialog. The text stays text: each match is a <mark> React element, never HTML.
 * Heading-coloured on the gold tint, at least 4.5:1 in both themes (tests/control-contrast.test.ts).
 */
export default function Highlighted({ text, query }: { text: string; query: string }) {
  return <>{highlightParts(text, query).map((part, index) =>
    part.match ? (
      <mark key={index} className="rounded-xs bg-unh-secondary/40 text-kb-heading dark:bg-unh-secondary/30 print:bg-transparent">
        {part.text}
      </mark>
    ) : (
      part.text
    ),
  )}</>;
}
