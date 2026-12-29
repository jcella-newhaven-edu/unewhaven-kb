// Shared by error.tsx, global-error.tsx, not-found.tsx and search/no-results.tsx. Uses the kb-*
// colors from globals.css, which switch with the theme, and the browse pages' heading, intro and
// focus outline (kb-focus), so the pages match the rest of the site.
// Contrast, light / dark: eyebrow 5.1:1 / 6:1, lead 6.4:1 / 9.7:1, title 14:1 / 16:1.
// The buttons are HeroUI's large pills (44px on phones, 40px from md up, and 44px on touch
// screens): primary for the main way on, outline for the others.
import { linkButton } from "@/components/button-styles";
import { browseStyles } from "./browse-styles";

export const errorPageStyles = {
  shell: "kb-shell flex-1 py-16 sm:py-24",
  eyebrow: "text-sm font-bold tracking-wider text-link uppercase",
  title: `mt-2 ${browseStyles.headingText}`,
  lead: `mt-4 ${browseStyles.introText}`,
  reference: "mt-2 text-sm text-kb-muted",
  primary: linkButton({ variant: "primary", size: "lg" }),
  secondary: linkButton({ variant: "outline", size: "lg" }),
} as const;
