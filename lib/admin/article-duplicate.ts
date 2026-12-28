// How Duplicate names a copy. Shared by the server action, which picks the copy's title and URL,
// and the dialogs, which show the title before the copy is made, so it must stay free of
// server-only imports.
import { slugFromTitle } from "@/lib/admin/slug";

const titleSuffix = " (copy)";
/** The longest title a save accepts (lib/admin/validation.ts). */
const titleMaxLength = 160;
/** The longest slug a new article may have (lib/admin/validation.ts). */
const slugMaxLength = 96;
/** How many URL slugs Duplicate tries before it gives up: the-slug-copy, then -copy-2 and so on. */
export const duplicateSlugAttempts = 100;

/**
 * "<title> (copy)", with the title shortened when needed so the result still fits the 160-character
 * limit. It is cut between characters, never inside one, and loses any space left at the cut.
 */
export function duplicateTitle(title: string) {
  const room = titleMaxLength - titleSuffix.length;
  const characters = Array.from(title.trim());
  while (characters.join("").length > room) characters.pop();
  return `${characters.join("").trimEnd()}${titleSuffix}`;
}

/**
 * The URL slugs a copy of `sourceSlug` may take, in the order to try them: `<slug>-copy`, then
 * `<slug>-copy-2`, `<slug>-copy-3` and so on. Each follows the new-article slug rule (lowercase words
 * joined by hyphens, at most 96 characters), even when the source's slug predates it.
 */
export function duplicateSlugCandidates(sourceSlug: string, count = duplicateSlugAttempts) {
  const base = slugFromTitle(sourceSlug);
  return Array.from({ length: count }, (_, index) => {
    const suffix = index === 0 ? "copy" : `copy-${index + 1}`;
    const kept = base.slice(0, slugMaxLength - suffix.length - 1).replace(/-+$/, "");
    return kept ? `${kept}-${suffix}` : suffix;
  });
}

/** Which saved version Duplicate copies: the working draft if there is one, else the article itself. */
export type DuplicateSource = "working-draft" | "published" | "draft";

export function duplicateSource({ published, hasWorkingDraft }: { published: boolean; hasWorkingDraft: boolean }): DuplicateSource {
  return hasWorkingDraft ? "working-draft" : published ? "published" : "draft";
}

/** How the dialogs and the Activity page name the version that was copied. */
export function duplicateSourceLabel(source: DuplicateSource) {
  return source === "working-draft" ? "the working draft" : source === "published" ? "the published version" : "the saved draft";
}
