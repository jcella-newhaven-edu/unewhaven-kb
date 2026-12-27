"use client";

import { Suspense, useEffect } from "react";
import { useSearchParams } from "next/navigation";

/**
 * Takes one-time notice parameters, such as ?saved=1 after a save, out of the address once the page
 * has shown the notice. A reload, Back or a copied link then doesn't announce the change again, even
 * after someone else has undone it. The notice stays on screen until the next navigation.
 */
export function ClearNoticeQuery({ names }: { names: readonly string[] }) {
  // The query string comes from the request, so it needs its own boundary under cacheComponents.
  return (
    <Suspense fallback={null}>
      <ClearNotice names={names} />
    </Suspense>
  );
}

function ClearNotice({ names }: { names: readonly string[] }) {
  const key = names.join("\n");
  // A save redirects back to the same page with a new notice, which leaves this component mounted:
  // the current query string makes the effect run again for it.
  const query = useSearchParams().toString();
  useEffect(() => {
    const url = new URL(window.location.href);
    const present = key.split("\n").filter((name) => url.searchParams.has(name));
    if (!present.length) return;
    for (const name of present) url.searchParams.delete(name);
    // Next.js folds replaceState into its router, so it keeps its own state and the new address.
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }, [key, query]);
  return null;
}
