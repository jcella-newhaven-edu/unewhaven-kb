"use client";

import { useEffect } from "react";
import Link from "next/link";

// Shown when a public page fails to render (for example, the database is unreachable).
// Renders inside the root layout, so the navbar and footer stay.
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : undefined;

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-16 sm:px-6 sm:py-24">
      <p className="text-xl font-semibold uppercase tracking-wider text-unh-tertiary dark:text-unh-tertiary-light">
        Error
      </p>
      <h1 className="mt-2 font-serif text-4xl tracking-tight text-unh-primary sm:text-5xl dark:text-white">
        Something went wrong
      </h1>
      <p className="mt-4 text-lg text-slate-600 dark:text-slate-300">
        This page couldn’t be loaded right now. Try again in a moment.
      </p>
      {digest && <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Reference: {digest}</p>}

      <div className="mt-8 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => retry()}
          className="rounded-md bg-unh-primary px-5 py-3 font-semibold text-white transition-colors hover:bg-unh-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus dark:bg-unh-secondary dark:text-unh-primary dark:hover:bg-unh-secondary-dark"
        >
          Try again
        </button>
        <Link
          href="/"
          className="rounded-md border border-slate-300 px-5 py-3 font-semibold text-unh-primary transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus dark:border-slate-600 dark:text-white dark:hover:bg-white/5"
        >
          Go to the home page
        </Link>
      </div>
    </main>
  );
}
