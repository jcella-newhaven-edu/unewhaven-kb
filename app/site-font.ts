import localFont from "next/font/local";

/**
 * The locally served preview font, behind Avenir in globals.css's font-sans stack. Its class sets
 * --font-kb-geist, so it goes on every <html> the app renders: the root layout's and
 * global-error.tsx's, which replaces the root layout when that fails. Defined once, so both share
 * one font file (Next.js hosts a font once per localFont call).
 */
export const siteFont = localFont({
  src: "./fonts/geist-latin.woff2",
  weight: "400 800",
  variable: "--font-kb-geist",
  display: "swap",
});
