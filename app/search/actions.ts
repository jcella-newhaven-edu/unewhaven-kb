"use server";

import { headers } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import { parseAudienceFilter } from "@/lib/article-audience";
import { normalizeSearchQuery, searchArticles, searchGuides } from "@/lib/data/search";
import { recordSearchMiss, searchMissLabel } from "@/lib/data/search-insights";
import { formField } from "@/lib/form-fields";
import { inferSearchAudience, searchPageHref } from "@/lib/search-audience";
import { throttledLog } from "@/lib/throttled-log";

/**
 * Whether a search found nothing for anyone. A miss is a search no guide answers: not one that only
 * the Audience filter emptied, so the plain search, with no filter and no audience picked from its
 * words, must find nothing. A search that picks an audience must also find nothing, or a bare
 * "student" with no guide that says "student" would count as a miss while it lists the guides
 * tagged for students.
 *
 * Each search asks for one guide: whether any matches is all this needs, and a search for more runs
 * the synonym lookup whenever it finds fewer than it asks for.
 */
async function foundNothing(query: string, filterChosen: boolean) {
  if ((await searchArticles(query, 1)).length > 0) return false;
  return filterChosen || !inferSearchAudience(query) || (await searchGuides(query, 1)).results.length === 0;
}

export async function submitSearch(form: FormData) {
  // A field sent twice, or as a file, is no search and no filter.
  const raw = formField(form, "q");
  const query = raw === null ? "" : normalizeSearchQuery(raw);
  const rawAudience = formField(form, "audience");
  // The form sends the Audience filter chosen in Refine results only when it narrows the search,
  // and "all" from it is no choice either: it is left out of the address, and the search may pick
  // an audience from its words. Only the results page's links ask for ?audience=all. The form sends
  // no topic, so a new search starts in every topic and a miss is never one only a topic emptied.
  const filter = parseAudienceFilter(rawAudience);
  const audience = filter === "all" ? null : filter;
  if (!query) redirect(searchPageHref("", audience));

  if (raw !== null && searchMissLabel(raw)) {
    try {
      if (await foundNothing(query, audience !== null)) {
        await recordSearchMiss(raw, (await headers()).get("x-forwarded-for"));
      }
    } catch (error) {
      unstable_rethrow(error);
      // Recording an insight is optional for completing a search, but a failure is logged, so
      // Search insights don't go quiet unnoticed. Without the query: it's what a reader typed.
      throttledLog("error", "Search miss could not be recorded.", { error });
    }
  }
  redirect(searchPageHref(query, audience));
}
