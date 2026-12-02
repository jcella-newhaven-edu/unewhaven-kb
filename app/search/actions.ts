"use server";

import { redirect } from "next/navigation";
import { FULL_SEARCH_RESULT_LIMIT, searchArticles } from "@/lib/data/search";
import { recordSearchMiss, searchMissLabel } from "@/lib/data/search-insights";

export async function submitSearch(form: FormData) {
  const raw = form.get("q");
  const query = typeof raw === "string" ? raw.replaceAll("\0", " ").trim().slice(0, 100).toWellFormed() : "";
  if (!query) redirect("/search");

  if (typeof raw === "string" && searchMissLabel(raw)) {
    try {
      if ((await searchArticles(query, FULL_SEARCH_RESULT_LIMIT + 1)).length === 0) await recordSearchMiss(raw);
    } catch {
      // Recording an insight is optional for completing a search.
    }
  }
  redirect(`/search?${new URLSearchParams({ q: query })}`);
}
