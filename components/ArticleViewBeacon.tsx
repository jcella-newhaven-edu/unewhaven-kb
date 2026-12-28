"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

export const ARTICLE_VIEWS_ENDPOINT = "/api/article-views";

/**
 * Counts one anonymous view of the article (see app/api/article-views/route.ts). It runs in the
 * browser after the page loads, never while the server renders it, so cached pages stay cached. A
 * page opened in a background tab or prerendered counts only once it is shown. Each visit sends at
 * most one request, and nothing is sent when the browser has Global Privacy Control on. Renders
 * nothing.
 *
 * A visit is a page load or a link to the article, even one read a few pages ago, but not Back or
 * Forward. Next.js keeps recent pages alive and restores them, this component included, on links as
 * well as on Back and Forward, so a plain "already sent" flag would miss a reader who follows a link
 * back to an article. The router's bfcacheId is new for each link or page load and the same for
 * Back and Forward, like the browser's own back/forward cache, which doesn't run a page's scripts
 * again either.
 */
export default function ArticleViewBeacon({ slug }: { slug: string }) {
  const { bfcacheId } = useRouter();
  // The visit last counted. A ref survives React's development double effect, so a visit still
  // sends one request.
  const counted = useRef<string | null>(null);

  useEffect(() => {
    if (counted.current === bfcacheId) return;
    if ((navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true) return;

    const send = () => {
      if (counted.current === bfcacheId || document.visibilityState !== "visible") return;
      counted.current = bfcacheId;
      document.removeEventListener("visibilitychange", send);
      const body = JSON.stringify({ slug });
      try {
        // A beacon outlives the page if the reader leaves at once. It returns false when the
        // browser won't queue it, and then a keepalive fetch tries instead.
        if (navigator.sendBeacon?.(ARTICLE_VIEWS_ENDPOINT, body)) return;
      } catch {
        // Some browsers throw instead of returning false; fall through to fetch.
      }
      fetch(ARTICLE_VIEWS_ENDPOINT, { method: "POST", body, keepalive: true, credentials: "same-origin" }).catch(() => {
        // A view that can't be sent is simply not counted.
      });
    };

    send();
    document.addEventListener("visibilitychange", send);
    return () => document.removeEventListener("visibilitychange", send);
  }, [slug, bfcacheId]);

  return null;
}
