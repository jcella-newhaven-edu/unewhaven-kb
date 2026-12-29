/**
 * For HeroUI SearchField's clear button, 20px by default: a 44px target on phones and touch screens
 * (the site's 44px rule), its icon unchanged, with a negative margin so the field is no taller. The
 * larger target is round and unfilled, so it doesn't show as a grey block against the field's edge.
 * Used by the search page's field and the search dialog's.
 */
export const clearButtonTouch = [
  "max-sm:-my-3 max-sm:me-0 max-sm:size-11 max-sm:rounded-full max-sm:bg-transparent",
  "pointer-coarse:-my-3 pointer-coarse:me-0 pointer-coarse:size-11 pointer-coarse:rounded-full pointer-coarse:bg-transparent",
].join(" ");

/** The page title type (text-title in globals.css), without the space above it: the browse pages', the admin pages' and the error pages'. */
const headingText = "text-title text-kb-heading wrap-anywhere";

/** The browse pages' intro type, without the space above it. */
const introText = "max-w-[40rem] text-lg leading-normal text-kb-muted";

/**
 * The selected state of every side-column choice (the Topics page's topics, Search's Refine results,
 * an article's Topics list): a shaded background and bold text only, never a coloured bar on the
 * edge or an underline. A link marks itself with aria-current="page", a TagGroup choice with
 * data-selected.
 */
const sidebarSelected = [
  "aria-[current=page]:bg-kb-highlight aria-[current=page]:font-bold aria-[current=page]:text-kb-heading",
  "data-[selected=true]:bg-kb-highlight data-[selected=true]:font-bold data-[selected=true]:text-kb-heading",
].join(" ");

/**
 * A choice in a side column or its phone picker: 36px tall, 44px on phones and touch screens, with
 * slightly larger type on phones. The others are medium (500), so the selected one's bold (700)
 * stands out, in Avenir Next's real faces on Macs too. Only the others get the hover tint, so a
 * hovered choice can't look selected.
 *
 * muted: grey text for a secondary choice, such as a subtopic, until it is selected.
 * inset: the focus outline inside the choice, for a list whose scrolling column would cut it off.
 * compact: less padding at the sides, for an article's narrow Topics column, where titles would
 * otherwise wrap onto more lines.
 */
export function sidebarLink({ muted = false, inset = false, compact = false }: { muted?: boolean; inset?: boolean; compact?: boolean } = {}) {
  return [
    "flex min-h-9 w-full items-center gap-2 rounded-md py-1.5 text-sm leading-snug font-medium no-underline",
    compact ? "px-1.5" : "px-2.5",
    muted ? "text-kb-muted" : "text-kb-heading",
    "not-aria-[current=page]:not-data-[selected=true]:hover:bg-kb-hover not-aria-[current=page]:not-data-[selected=true]:hover:text-kb-heading",
    "max-tablet:text-md touch:min-h-11",
    sidebarSelected,
    inset ? "kb-focus-inset" : "kb-focus",
  ].join(" ");
}

export const browseStyles = {
  shell: "kb-shell flex-1 pt-[clamp(1.5rem,4vw,2.5rem)] pb-14",
  heading: `mt-[1.55rem] ${headingText}`,
  headingText,
  intro: `mt-3 ${introText}`,
  introText,
  status: "mt-6 max-w-[50.625rem] text-sm leading-normal text-kb-muted wrap-anywhere",
  /** A choice's count at its end: "17", which screen readers hear as "17 guides". */
  sidebarCount: "ms-auto ps-2 text-xs font-normal tabular-nums text-kb-muted max-tablet:text-sm",
  /**
   * A guide's title in a list of guides, the same in all three: the rows and cards of ArticleList
   * (related guides, a getting started page), search results (GuideResults) and the Topics and All
   * guides columns (GuideColumns). Each list sets the size: 15px in rows and columns, 18px in results.
   */
  guideTitle: "leading-snug font-bold text-pretty wrap-anywhere",
  /** A side column's heading, such as "Choose a topic" or "Refine results". */
  sidebarHeading: "mb-2 ps-2.5 text-sm leading-snug font-extrabold text-kb-heading",
};
