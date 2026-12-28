import { connection } from "next/server";
import { getSearchSuggestions } from "@/lib/data/search";
import { throttledLog } from "@/lib/throttled-log";
import GuideResults from "./guide-results";

// Loaded at request time, so the build needs no database. Optional, so a failed lookup
// leaves the page's own message in place instead of reaching the error page. Used by the
// not-found page and by a search that finds nothing, in the search results' style.
export default async function NotFoundSuggestions({ className = "mt-14 border-t border-kb-line pt-8" }: { className?: string }) {
  await connection();
  const suggestions = await getSearchSuggestions(4).catch((error: unknown) => {
    throttledLog("error", "Could not load suggested articles.", { error });
    return [];
  });
  if (suggestions.length === 0) return null;

  return (
    <section aria-labelledby="suggestions-heading" className={className}>
      <h2 id="suggestions-heading" className="text-2xl leading-tight font-extrabold tracking-[-0.045em] text-kb-heading">
        Recently updated articles
      </h2>
      <GuideResults guides={suggestions} className="mt-5" />
    </section>
  );
}
