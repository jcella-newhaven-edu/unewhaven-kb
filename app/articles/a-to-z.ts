// Shapes the All guides page: every published guide once, under the letter its title starts with.
// Pure functions with no server imports, so they can be tested directly.
import { guideHref, type GuideLink } from "@/lib/browse-links";

/** Titles that start with a digit. */
export const DIGITS = "0–9";
/** Titles that start with anything other than a digit or a letter from A to Z, after accents are folded. */
export const OTHER = "#";
export const LETTERS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];

export type LetterGroup = {
  /** "A" to "Z", DIGITS or OTHER. */
  letter: string;
  /** The heading's id, which the letter bar links to: "letter-a", "letter-0-9" or "letter-other". */
  id: string;
  guides: GuideLink[];
};

const leadingPunctuation = /^[\p{P}\s]+/u;
const combiningMarks = /\p{M}/gu;

/** The title without leading punctuation, such as quotes or brackets, which sorting and grouping ignore. */
const sortableTitle = (title: string) => title.replace(leadingPunctuation, "");

/** The group a title is listed under: "É" goes under E, "3D printing" under 0–9, "Ω" under #. */
export function letterFor(title: string): string {
  const first = [...sortableTitle(title).normalize("NFD").replace(combiningMarks, "")][0];
  if (!first) return OTHER;
  if (/\p{Nd}/u.test(first)) return DIGITS;
  const letter = first.toUpperCase()[0];
  return letter >= "A" && letter <= "Z" ? letter : OTHER;
}

export const letterId = (letter: string) =>
  `letter-${letter === DIGITS ? "0-9" : letter === OTHER ? "other" : letter.toLowerCase()}`;

const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

/**
 * Every guide once, A to Z, under its letter: 0–9 first, then A to Z, then # for anything else.
 * Letters with no guides are left out. Inside a letter, titles sort ignoring case, accents and
 * leading punctuation, with numbers in number order ("Step 2" before "Step 10"), then by slug.
 */
export function groupByLetter(guides: readonly { slug: string; title: string; audience?: GuideLink["audience"] }[]): LetterGroup[] {
  const unique = [...new Map(guides.map((guide) => [guide.slug, guide])).values()];
  const byLetter = new Map<string, GuideLink[]>();
  for (const guide of unique) {
    const letter = letterFor(guide.title);
    const link: GuideLink = { slug: guide.slug, title: guide.title, href: guideHref(guide.slug), audience: guide.audience };
    const list = byLetter.get(letter);
    if (list) list.push(link);
    else byLetter.set(letter, [link]);
  }
  return [DIGITS, ...LETTERS, OTHER]
    .filter((letter) => byLetter.has(letter))
    .map((letter) => ({
      letter,
      id: letterId(letter),
      guides: byLetter.get(letter)!.sort((a, b) =>
        collator.compare(sortableTitle(a.title), sortableTitle(b.title)) || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0)),
    }));
}
