import { PHASE_PRODUCTION_SERVER } from "next/constants";
import { shouldServeStreamingMetadata } from "next/dist/server/lib/streaming-metadata";
import { describe, expect, it } from "vitest";
import nextConfig from "@/next.config";

// Next.js stores the configured RegExp as its source and tests it case-insensitively per request.
const pattern = nextConfig(PHASE_PRODUCTION_SERVER).htmlLimitedBots?.source;
const getsMetadataInHead = (userAgent: string) => !shouldServeStreamingMetadata(userAgent, pattern);

describe("user agents that get metadata in <head>", () => {
  it("sets a pattern, which replaces Next.js's own list", () => {
    expect(pattern).toBeTruthy();
  });

  it("includes Googlebot, so Google sees the canonical link", () => {
    expect(getsMetadataInHead("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)")).toBe(true);
    expect(
      getsMetadataInHead(
        "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      ),
    ).toBe(true);
  });

  it("includes Mastodon's preview fetcher", () => {
    expect(getsMetadataInHead("http.rb/5.2.0 (Mastodon/4.3.0; +https://mastodon.social/)")).toBe(true);
  });

  it("keeps Next.js's default list", () => {
    for (const userAgent of [
      "Mozilla/5.0 (Windows NT 6.1; WOW64) SkypeUriPreview Preview/0.5 skype-url-preview@microsoft.com",
      "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
      "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
      "LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)",
      "Twitterbot/1.0",
      "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
    ]) {
      expect(getsMetadataInHead(userAgent), userAgent).toBe(true);
    }
  });

  it("still streams metadata to browsers, so they keep the prerendered shell", () => {
    expect(
      getsMetadataInHead(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
      ),
    ).toBe(false);
    expect(
      getsMetadataInHead(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
      ),
    ).toBe(false);
  });
});
