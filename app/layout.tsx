import type { Metadata } from "next";
import { Suspense } from "react";
import "./globals.css";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import SiteAlerts from "@/components/SiteAlerts";
import NoScriptNotice from "@/components/NoScriptNotice";
import AppRouterProvider from "@/components/AppRouterProvider";
import LinkChoiceRecorder from "@/components/LinkChoice";
import { SearchProvider } from "@/components/SearchDialog";
import { SITE_OPEN_GRAPH, SITE_TWITTER } from "@/lib/link-previews";
import { SITE_DESCRIPTION, SITE_NAME, SITE_ORIGIN } from "@/lib/site-links";
import { themeScript } from "@/lib/theme";
import SkipLink from "@/components/SkipLink";
import { siteFont } from "./site-font";

export const metadata: Metadata = {
  // Relative metadata URLs resolve against the production site, on dev too (see SITE_ORIGIN).
  metadataBase: new URL(SITE_ORIGIN),
  // The site's full name: a tab or search result has no header beside it to name the University.
  title: {
    default: SITE_NAME,
    template: `%s | ${SITE_NAME}`,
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
      className={`h-full scroll-pt-[calc(var(--kb-header-height)+1rem)] antialiased scheme-light dark:scheme-dark motion-safe:data-[theme-transition]:transition-(--kb-theme-transition) motion-safe:data-[theme-transition]:duration-[260ms] motion-safe:data-[theme-transition]:ease-in-out ${siteFont.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="flex min-h-full flex-col bg-background font-sans text-foreground">
        {/* On admin pages it goes past the admin menu to the page (components/SkipLink.tsx). */}
        <SkipLink />
        <AppRouterProvider>
          <SearchProvider>
            <Navbar />
            {/* The pages' content streams in and shows only once scripts run; without them, this says why. */}
            <NoScriptNotice />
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
