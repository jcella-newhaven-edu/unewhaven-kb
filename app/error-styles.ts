// Shared by error.tsx, global-error.tsx and not-found.tsx. Uses the kb-* colors from
// globals.css, which switch with the theme, so the pages match the rest of the site.
// Contrast, light / dark: eyebrow 5.1:1 / 6:1, lead 6.4:1 / 9.7:1, title 14:1 / 16:1,
// primary button 14:1 / 9.4:1 (7.6:1 on hover in dark).
const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
const button = `inline-flex min-h-11 items-center rounded-[0.625rem] px-5 font-bold motion-safe:transition-colors ${focus}`;

export const errorPageStyles = {
  shell: "kb-shell flex-1 py-16 sm:py-24",
  eyebrow: "text-sm font-bold tracking-wider text-link uppercase",
  title: "mt-2 text-[clamp(2rem,3.15vw,2.9375rem)] leading-[1.08] font-[750] tracking-[-0.045em] text-kb-heading wrap-anywhere",
  lead: "mt-4 max-w-[40rem] text-[1.0625rem] leading-[1.55] text-kb-muted",
  reference: "mt-2 text-sm text-kb-muted",
  primary: `${button} bg-unh-primary text-white hover:bg-unh-primary/90 dark:bg-unh-secondary dark:text-unh-primary dark:hover:bg-unh-secondary-dark`,
  secondary: `${button} border border-kb-line bg-background text-kb-heading hover:border-link hover:bg-kb-hover`,
} as const;
