"use server";

import { headers } from "next/headers";
import type { ArticleFeedbackResult } from "@/lib/article-feedback";
import { parseArticleFeedback, recordArticleFeedback } from "@/lib/data/article-feedback";
import { log } from "@/lib/log";

/**
 * Records a "Was this article helpful?" answer. Called by the widget under each article; it
 * changes no cached page, so it neither refreshes nor revalidates anything. Every failure comes
 * back as { status: "error" } and is logged here, never thrown to the browser.
 */
export async function submitArticleFeedback(input: unknown): Promise<ArticleFeedbackResult> {
  const feedback = parseArticleFeedback(input);
  if (!feedback) return { status: "error" };

  try {
    const outcome = await recordArticleFeedback(feedback, (await headers()).get("x-forwarded-for"));
    // An answer past a daily limit is dropped quietly and still thanked: the limits only bound
    // abuse, and readers sharing a campus address must never be told they already answered.
    if (outcome === "not-found") return { status: "error" };
    return { status: "recorded" };
  } catch (error) {
    log("error", "Article feedback could not be recorded.", { error, slug: feedback.slug });
    return { status: "error" };
  }
}
