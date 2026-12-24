// Shared by error.tsx, global-error.tsx and not-found.tsx.
export const errorPageStyles = {
  eyebrow: "text-xl font-semibold uppercase tracking-wider text-unh-tertiary dark:text-unh-tertiary-light",
  title: "mt-2 font-serif text-4xl tracking-tight text-unh-primary sm:text-5xl dark:text-white",
  lead: "mt-4 text-lg text-slate-600 dark:text-slate-300",
  primary: "rounded-md bg-unh-primary px-5 py-3 font-semibold text-white transition-colors hover:bg-unh-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus dark:bg-unh-secondary dark:text-unh-primary dark:hover:bg-unh-secondary-dark",
  secondary: "rounded-md border border-slate-300 px-5 py-3 font-semibold text-unh-primary transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus dark:border-slate-600 dark:text-white dark:hover:bg-white/5",
} as const;
