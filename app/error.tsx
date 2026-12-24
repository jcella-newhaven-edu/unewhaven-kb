"use client";

import { useEffect } from "react";
import Link from "next/link";
import { errorPageStyles } from "./error-styles";

// Shown when a public page fails to render (for example, the database is unreachable).
// Renders inside the root layout, so the navbar and footer stay.
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : undefined;

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-16 sm:px-6 sm:py-24">
      <p className={errorPageStyles.eyebrow}>
        Error
      </p>
      <h1 className={errorPageStyles.title}>
        Something went wrong
      </h1>
      <p className={errorPageStyles.lead}>
        This page couldn’t be loaded right now. Try again in a moment.
      </p>
      {digest && <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Reference: {digest}</p>}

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
  );
}
