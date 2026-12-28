"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { parseAudienceFilter } from "@/lib/article-audience";
import { FULL_SEARCH_RESULT_LIMIT, normalizeSearchQuery, searchArticles } from "@/lib/data/search";
import { recordSearchMiss, searchMissLabel } from "@/lib/data/search-insights";

/** The results page for a search, with the Audience filter when it isn't All. */
function resultsHref(query: string, audience: ReturnType<typeof parseAudienceFilter>) {
  const params = new URLSearchParams(query ? { q: query } : {});
  if (audience !== "all") params.set("audience", audience);
  return params.size ? `/search?${params}` : "/search";
}

export async function submitSearch(form: FormData) {
  const raw = form.get("q");
  const query = typeof raw === "string" ? normalizeSearchQuery(raw) : "";
  const rawAudience = form.get("audience");
  const audience = parseAudienceFilter(typeof rawAudience === "string" ? rawAudience : null);
  if (!query) redirect(resultsHref("", audience));

  // A miss is a search that finds nothing at all, whatever the filter, so insights count only
  // what no guide answers.
  if (typeof raw === "string" && searchMissLabel(raw)) {
    try {
      if ((await searchArticles(query, FULL_SEARCH_RESULT_LIMIT + 1)).length === 0) {
        await recordSearchMiss(raw, (await headers()).get("x-forwarded-for"));
      }
    } catch {
      // Recording an insight is optional for completing a search.
    }
  }
  redirect(resultsHref(query, audience));
}
