export const browseFocus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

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
  summary: "mt-[0.3rem] block text-sm leading-[1.45] text-kb-muted",
  meta: "mt-[0.3rem] block text-[0.8125rem] leading-[1.45] text-kb-muted",
  arrow: "size-4 flex-none text-kb-muted",
};
