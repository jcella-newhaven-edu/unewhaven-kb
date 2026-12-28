"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { parseAudienceFilter } from "@/lib/article-audience";
import { FULL_SEARCH_RESULT_LIMIT, normalizeSearchQuery, searchArticles, searchGuides } from "@/lib/data/search";
import { recordSearchMiss, searchMissLabel } from "@/lib/data/search-insights";
import { inferSearchAudience, searchPageHref } from "@/lib/search-audience";

/**
 * Whether a search found nothing for anyone. A miss is a search no guide answers: not one that only
 * the Audience filter emptied, so the plain search, with no filter and no audience picked from its
 * words, must find nothing. A search that picks an audience must also find nothing, or a bare
 * "student" with no guide that says "student" would count as a miss while it lists the guides
 * tagged for students.
 */
async function foundNothing(query: string, filterChosen: boolean) {
  if ((await searchArticles(query, FULL_SEARCH_RESULT_LIMIT + 1)).length > 0) return false;
  return filterChosen || !inferSearchAudience(query) || (await searchGuides(query, 1)).results.length === 0;
}

export async function submitSearch(form: FormData) {
  const raw = form.get("q");
  const query = typeof raw === "string" ? normalizeSearchQuery(raw) : "";
  const rawAudience = form.get("audience");
  // The form's select sends "all" by default, so "all" from the form is no choice: it is left out
  // of the address, and the search may pick an audience from its words. Only the results page's
  // "Search all audiences" link asks for ?audience=all.
  const filter = parseAudienceFilter(typeof rawAudience === "string" ? rawAudience : null);
  const audience = filter === "all" ? null : filter;
  if (!query) redirect(searchPageHref("", audience));

  if (typeof raw === "string" && searchMissLabel(raw)) {
    try {
      if (await foundNothing(query, audience !== null)) {
        await recordSearchMiss(raw, (await headers()).get("x-forwarded-for"));
      }
    } catch {
      // Recording an insight is optional for completing a search.
    }
  }
  redirect(searchPageHref(query, audience));
}
