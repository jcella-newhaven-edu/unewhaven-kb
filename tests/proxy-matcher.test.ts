import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { describe, expect, it } from "vitest";
import { config } from "@/proxy";

const runsProxy = (url: string, headers: Record<string, string> = {}) =>
  unstable_doesMiddlewareMatch({ config, url: `https://kb.example.edu${url}`, headers });

describe("proxy matcher", () => {
  it("checks article and topic pages, including client-side navigations", () => {
    for (const path of ["/articles/reset-password", "/topics/accounts"]) {
      expect(runsProxy(path), path).toBe(true);
      expect(runsProxy(path, { rsc: "1" }), path).toBe(true);
    }
    expect(runsProxy("/search")).toBe(false);
    expect(runsProxy("/articles")).toBe(false);
  });

  it("leaves the banner's alert refresh alone", () => {
    expect(runsProxy("/api/site-alerts")).toBe(false);
  });

  it("skips router prefetches", () => {
    for (const path of ["/articles/reset-password", "/topics/accounts"]) {
      expect(runsProxy(path, { rsc: "1", "next-router-prefetch": "1" }), path).toBe(false);
    }
  });

  it("still checks a page request that only claims to be a prefetch", () => {
    for (const path of ["/articles/made-up", "/topics/made-up"]) {
      expect(runsProxy(path, { "next-router-prefetch": "1" }), path).toBe(true);
    }
  });
});
