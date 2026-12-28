"use client";

import { useEffect, useRef } from "react";

export const ARTICLE_VIEWS_ENDPOINT = "/api/article-views";

/**
 * Counts one anonymous view of the article (see app/api/article-views/route.ts). It runs in the
 * browser after the page loads, never while the server renders it, so cached pages stay cached. A
 * page opened in a background tab or prerendered counts only once it is shown. Each page load sends
 * at most one request, and nothing is sent when the browser has Global Privacy Control on. Renders
 * nothing.
 */
export default function ArticleViewBeacon({ slug }: { slug: string }) {
  // Survives React's development double effect, so a page load still sends one request.
  const sent = useRef(false);

  useEffect(() => {
    if (sent.current) return;
    if ((navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true) return;

    const send = () => {
      if (sent.current || document.visibilityState !== "visible") return;
      sent.current = true;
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
  }, [slug]);

  return null;
}
