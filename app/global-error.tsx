"use client";

import { useEffect } from "react";
import Link from "next/link";
import "./globals.css";
import { SITE_NAME } from "@/lib/site-links";
import { THEME_STORAGE_KEY, themeScript } from "@/lib/theme";
import { errorPageStyles } from "./error-styles";
import { siteFont } from "./site-font";

// Replaces the root layout when it fails, so it brings its own document, styles and theme.
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  // The theme script only runs on a full page load; reapply the theme after a client-side error.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      const dark = saved ? saved === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
      document.documentElement.classList.toggle("dark", dark);
    } catch {}
  }, []);

  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : undefined;

  return (
    // suppressHydrationWarning: the theme script adds the "dark" class before React loads.
    // The font class, as on the root layout's <html>, so font-sans has its preview font.
    <html lang="en" className={`h-full antialiased scheme-light dark:scheme-dark ${siteFont.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="flex min-h-full flex-col bg-background font-sans text-foreground">
        <title>{`Something went wrong | ${SITE_NAME}`}</title>
        <main className={errorPageStyles.shell}>
          <p className={errorPageStyles.eyebrow}>
            Error
          </p>
          <h1 className={errorPageStyles.title}>
            Something went wrong
          </h1>
          <p className={errorPageStyles.lead}>
            The {SITE_NAME} couldn’t be loaded right now. Try again in a moment.
          </p>
          {digest && <p className={errorPageStyles.reference}>Reference: {digest}</p>}

          <div className="mt-8 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => retry()}
              className={errorPageStyles.primary}
            >
              Try again
            </button>
            <Link
              href="/"
              className={errorPageStyles.secondary}
            >
              Go to the home page
            </Link>
          </div>
        </main>
      </body>
    </html>
  );
}
