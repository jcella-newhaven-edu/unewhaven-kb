import Link from "next/link";
import { connection } from "next/server";
import { getRecentArticles } from "@/lib/data/articles";

// Loaded at request time, so the build needs no database. Optional, so a failed lookup
// leaves the not-found message in place instead of reaching the error page.
export default async function NotFoundSuggestions() {
  await connection();
  const suggestions = await getRecentArticles(4).catch((error: unknown) => {
    console.error("Could not load not-found suggestions:", error instanceof Error ? error.message : error);
    return [];
  });
  if (suggestions.length === 0) return null;

  return (
    <section aria-labelledby="suggestions-heading" className="mt-14 border-t border-kb-line pt-8">
      <h2 id="suggestions-heading" className="text-2xl leading-[1.18] font-[720] tracking-[-0.045em] text-kb-heading">
        Recently updated articles
      </h2>
      <ul className="mt-4 space-y-3">
        {suggestions.map((a) => (
          <li key={a.slug}>
            <Link
              href={`/articles/${encodeURIComponent(a.slug)}`}
              className="rounded-sm font-[650] text-link underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              {a.title}
            </Link>
            {a.summary && <p className="mt-0.5 text-sm leading-[1.45] text-kb-muted">{a.summary}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
