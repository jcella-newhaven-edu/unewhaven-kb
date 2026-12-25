import { Fragment, type ReactNode } from "react";

/**
 * Keeps each hyphenated word, such as "Wi-Fi", on one line in a short label, so it never breaks as
 * "Wi-" and "Fi". The text itself is unchanged: the words are only wrapped in no-wrap spans.
 */
export function keepHyphenatedWords(text: string): ReactNode {
  const parts = text.split(/(\S*\p{Dash_Punctuation}\S*)/u);
  if (parts.length === 1) return text;
  return parts.map((part, index) => index % 2
    ? <span key={index} className="whitespace-nowrap">{part}</span>
    : <Fragment key={index}>{part}</Fragment>);
}

/**
 * Keeps the last word of a label on the same line as what follows it, such as a chevron, so the
 * chevron always sits right after the text, wherever the text wraps.
 */
export function withLastWord(text: string, after: ReactNode): ReactNode {
  const trimmed = text.trimEnd();
  const split = trimmed.lastIndexOf(" ");
  return (
    <>
      {trimmed.slice(0, split + 1)}
      <span className="whitespace-nowrap">{trimmed.slice(split + 1)}{after}</span>
    </>
  );
}
