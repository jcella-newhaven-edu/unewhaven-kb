import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import NeedMoreHelp from "@/components/NeedMoreHelp";
import { getRecentArticles } from "@/lib/data/articles";
import { errorPageStyles } from "./error-styles";

// Shown when a page calls notFound() (e.g. an article that doesn't exist) and for any URL
// that matches no route. Renders inside the root layout, so the navbar and footer stay.
export default function NotFound() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-16 sm:px-6 sm:py-24">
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
        <Suggestions />
      </Suspense>

      <NeedMoreHelp className="mt-14" />
    </main>
  );
}

// Loaded at request time, so the build needs no database. Optional, so a failed lookup
// leaves the not-found message in place instead of reaching the error page.
async function Suggestions() {
  await connection();
  const suggestions = await getRecentArticles(4).catch((error: unknown) => {
    console.error("Could not load not-found suggestions:", error instanceof Error ? error.message : error);
    return [];
  });
  if (suggestions.length === 0) return null;

  return (
    <section aria-labelledby="suggestions-heading" className="mt-14 border-t border-slate-200 pt-8 dark:border-slate-700">
      <h2 id="suggestions-heading" className="font-serif text-xl text-unh-primary dark:text-white">
        Recently updated articles
      </h2>
      <ul className="mt-4 space-y-3">
        {suggestions.map((a) => (
          <li key={a.slug}>
            <Link
              href={`/articles/${encodeURIComponent(a.slug)}`}
              className="font-medium text-link underline decoration-2 underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              {a.title}
            </Link>
            {a.summary && <p className="text-sm text-slate-600 dark:text-slate-400">{a.summary}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
