import type { Metadata } from "next";
import { Suspense } from "react";
import localFont from "next/font/local";
import "./globals.css";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import SiteAlerts from "@/components/SiteAlerts";
import AppRouterProvider from "@/components/AppRouterProvider";
import LinkChoiceRecorder from "@/components/LinkChoice";
import { SearchProvider } from "@/components/SearchDialog";
import { SITE_OPEN_GRAPH, SITE_TWITTER } from "@/lib/link-previews";
import { SITE_DESCRIPTION, SITE_ORIGIN } from "@/lib/site-links";
import { themeScript } from "@/lib/theme";

const geist = localFont({
  src: "./fonts/geist-latin.woff2",
  weight: "400 800",
  variable: "--font-kb-geist",
  display: "swap",
});

export const metadata: Metadata = {
  // Relative metadata URLs resolve against the production site, on dev too (see SITE_ORIGIN).
  metadataBase: new URL(SITE_ORIGIN),
  title: {
    default: "IT Knowledge Base | University of New Haven",
    template: "%s | IT Knowledge Base",
  },
  // Pages without a description of their own, such as Topics and All guides, use the home page's intro.
  description: SITE_DESCRIPTION,
  // Link previews. Pages without Open Graph fields of their own get these, with their own title and
  // description filled in by Next.js, and the share image from ./opengraph-image.tsx. Pages that
  // set their own use pagePreview() from lib/link-previews.ts. The admin layout turns both off.
  openGraph: SITE_OPEN_GRAPH,
  twitter: SITE_TWITTER,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: the theme script adds the "dark" class before React loads.
    <html
      lang="en"
      className={`h-full scroll-pt-[calc(var(--kb-header-height)+1rem)] antialiased scheme-light [--kb-header-height:4.625rem] max-[48rem]:[--kb-header-height:4rem] dark:scheme-dark motion-safe:data-[theme-transition]:transition-(--kb-theme-transition) motion-safe:data-[theme-transition]:duration-[260ms] motion-safe:data-[theme-transition]:ease-in-out ${geist.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="flex min-h-full flex-col bg-background font-sans text-foreground">
        <a
          href="#kb-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-60 focus:rounded-lg focus:bg-background focus:px-4 focus:py-2 focus:text-link focus:outline-2 focus:outline-focus"
        >
          Skip to content
        </a>
        <AppRouterProvider>
          <SearchProvider>
            <Navbar />
            {/* Request-time, so it never needs the database at build time. Empty while loading. */}
            <Suspense fallback={null}>
              <SiteAlerts />
            </Suspense>
            <div id="kb-content" tabIndex={-1} className="flex flex-1 flex-col focus:outline-none">
              {children}
            </div>
          </SearchProvider>
          <Footer />
        </AppRouterProvider>
        {/* Remembers the last link clicked, for pages that move focus after a navigation. */}
        <LinkChoiceRecorder />
      </body>
    </html>
  );
}
