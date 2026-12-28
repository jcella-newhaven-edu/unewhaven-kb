import { unstable_rethrow } from "next/navigation";
import type { NextRequest } from "next/server";
import { getSearchSuggestions, normalizeSearchQuery, searchGuides } from "@/lib/data/search";
import { throttledLog } from "@/lib/throttled-log";

// JSON for the search dialog, which runs in the browser: GET /api/search?q=reset
// With no query it returns suggestions (recently updated articles) instead. inferredAudience is the
// audience picked from the search's words, whose guides come first, or null (lib/data/search.ts).
// Pages search on the server directly (see app/search/page.tsx) instead of calling this.
export async function GET(request: NextRequest) {
  const q = normalizeSearchQuery(request.nextUrl.searchParams.get("q") ?? "");
  try {
    const { results, inferredAudience } = q ? await searchGuides(q) : { results: await getSearchSuggestions(), inferredAudience: null };
    return Response.json({ results, inferredAudience });
  } catch (error) {
    unstable_rethrow(error);
    // The search dialog shows a retry button for any failed response.
    throttledLog("error", "Search request failed.", { error });
    return Response.json(
      { error: "Search is unavailable. Try again." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
