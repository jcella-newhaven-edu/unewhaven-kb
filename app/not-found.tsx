import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import NeedMoreHelp from "@/components/NeedMoreHelp";
import { errorPageStyles } from "./error-styles";
import NotFoundSuggestions from "./not-found-suggestions";

// Its own tab title, so a broken link isn't announced with the home page's name.
export const metadata: Metadata = { title: "Page not found" };

// Shown when a page calls notFound() (e.g. an article that doesn't exist) and for any URL
// that matches no route. Renders inside the root layout, so the navbar and footer stay.
export default function NotFound() {
  return (
    <main className={errorPageStyles.shell}>
      <div className="max-w-3xl">
        <p className={errorPageStyles.eyebrow}>
          404
        </p>
        <h1 className={errorPageStyles.title}>
          We couldn’t find that page
        </h1>
        <p className={errorPageStyles.lead}>
          It may have been moved or renamed, or the link may be mistyped.
        </p>

        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            href="/"
            className={errorPageStyles.primary}
          >
            Go to the home page
          </Link>
          <Link
            href="/topics"
            className={errorPageStyles.secondary}
          >
            Browse topics
          </Link>
        </div>

        <Suspense>
          <NotFoundSuggestions />
        </Suspense>

        <NeedMoreHelp className="mt-14" />
      </div>
    </main>
  );
}
