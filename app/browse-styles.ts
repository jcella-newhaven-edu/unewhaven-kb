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

/** The browse pages' H1 type, without the space above it. */
const headingText = "text-[clamp(2rem,3.15vw,2.9375rem)] leading-[1.08] font-[750] tracking-[-0.045em] text-kb-heading wrap-anywhere";

/** The browse pages' intro type, without the space above it. */
const introText = "max-w-[40rem] text-[1.0625rem] leading-[1.55] text-kb-muted";

export const browseStyles = {
  shell: "kb-shell flex-1 pt-[clamp(1.5rem,4vw,2.5rem)] pb-14",
  heading: `mt-[1.55rem] ${headingText}`,
  headingText,
  intro: `mt-3 ${introText}`,
  introText,
  status: "mt-6 max-w-[50.625rem] text-sm leading-normal text-kb-muted wrap-anywhere",
};
