export const browseFocus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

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

export const browseStyles = {
  shell: "kb-shell flex-1 pt-[clamp(1.5rem,4vw,2.5rem)] pb-14",
  heading: `mt-[1.55rem] ${headingText}`,
  headingText,
  intro: `mt-3 ${introText}`,
  introText,
  status: "mt-6 max-w-[50.625rem] text-sm leading-normal text-kb-muted wrap-anywhere",
};
