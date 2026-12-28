import type { NextRequest } from "next/server";
import { hasAdminSessionCookie } from "@/lib/admin/auth";
import { isLikelyBot, parseArticleView, recordArticleView } from "@/lib/data/article-views";
import { readBoundedBody } from "@/lib/request-body";
import { throttledLog } from "@/lib/throttled-log";

// A slug is at most 200 characters; this leaves room for JSON escapes and nothing more.
const MAX_BODY_BYTES = 1024;

const headers = { "Cache-Control": "no-store" };

function noContent() {
  return new Response(null, { status: 204, headers });
}

/**
 * Why a view request isn't counted, or null to count it. Checked before the body is read, from
 * headers only, and none of them is stored.
 * - Another site's page sending views for its visitors (Sec-Fetch-Site says so).
 * - Global Privacy Control: counting is anonymous, but a visitor who asks not to be tracked isn't
 *   counted at all. Do Not Track is retired and not checked.
 * - A likely bot or script, by user agent.
 * - Someone signed in to the admin area, so staff checking their own articles don't inflate the
 *   counts. Only the cookie's presence is checked, so a stale cookie also skips counting.
 */
function skipReason(request: NextRequest) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return "cross-site";
  if (request.headers.get("sec-gpc") === "1") return "privacy-control";
  if (isLikelyBot(request.headers.get("user-agent"))) return "bot";
  if (hasAdminSessionCookie(request)) return "signed-in";
  return null;
}

// Counts one view of a published article: POST /api/article-views with {"slug":"..."}, sent by
// components/ArticleViewBeacon.tsx once per page load after the page is shown. Answers 204 whether
// or not the view was counted, so nobody learns about the caps or which requests were skipped, and
// 400 only for a body that isn't a view. A database failure is logged at most once a minute and
// still answers 204: the reader never waits for or sees this request.
export async function POST(request: NextRequest) {
  if (skipReason(request)) return noContent();

  let slug: string | null = null;
  try {
    const body = await readBoundedBody(request, MAX_BODY_BYTES);
    if (body) slug = parseArticleView(new TextDecoder("utf-8", { fatal: true }).decode(body));
  } catch {
    // No body, or bytes that aren't UTF-8.
  }
  if (!slug) return new Response(null, { status: 400, headers });

  try {
    await recordArticleView(slug, request.headers.get("x-forwarded-for"));
  } catch (error) {
    throttledLog("error", "An article view could not be recorded.", { error });
  }
  return noContent();
}
