"use client";

import { useEffect } from "react";
import Link from "next/link";
import NeedMoreHelp from "@/components/NeedMoreHelp";
import { SITE_NAME } from "@/lib/site-links";
import { errorPageStyles } from "./error-styles";

// Shown when a public page fails to render (for example, the database is unreachable).
// Renders inside the root layout, so the navbar and footer stay.
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : undefined;

  return (
    <main className={errorPageStyles.shell}>
      {/* Error boundaries can't export metadata; React moves this <title> into the head, ahead of
          the failed page's own, so the tab no longer names a page that didn't load. */}
      <title>{`Something went wrong | ${SITE_NAME}`}</title>
      <p className={errorPageStyles.eyebrow}>
        Error
      </p>
      <h1 className={errorPageStyles.title}>
        Something went wrong
      </h1>
      <p className={errorPageStyles.lead}>
        This page couldn’t be loaded right now. Try again in a moment.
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

      {/* Static, so it shows even when the database is what failed. No copy button: the
          reference above identifies the failure better than the address does. */}
      <NeedMoreHelp showCopyLink={false} className="mt-14 max-w-3xl" />
    </main>
  );
}
