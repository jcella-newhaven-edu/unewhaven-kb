import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { LOCAL_GETTING_STARTED_GROUP_BY_SLUG, PUBLISHED_ARTICLE_BY_SLUG } from "@/lib/data/published-lookups";
import { queryLookupRows } from "@/lib/postgres";
import { config, proxy } from "@/proxy";

vi.mock("@/lib/postgres", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/postgres")>(),
  queryLookupRows: vi.fn(async () => []),
}));

const runsProxy = (url: string, headers: Record<string, string> = {}) =>
  unstable_doesMiddlewareMatch({ config, url: `https://kb.newhaven.edu${url}`, headers });

describe("proxy matcher", () => {
  it("checks article, topic and getting started pages, including client-side navigations", () => {
    for (const path of ["/articles/reset-password", "/topics/accounts", "/getting-started/faculty-and-staff"]) {
      expect(runsProxy(path), path).toBe(true);
      expect(runsProxy(path, { rsc: "1" }), path).toBe(true);
    }
    expect(runsProxy("/search")).toBe(false);
    expect(runsProxy("/articles")).toBe(false);
    expect(runsProxy("/getting-started")).toBe(false);
  });

  it("checks the All guides page only for an old topic link", () => {
    expect(runsProxy("/articles?topic=printing")).toBe(true);
    expect(runsProxy("/articles?topic=printing", { rsc: "1" })).toBe(true);
    expect(runsProxy("/articles?utm_source=newsletter")).toBe(false);
    // The Audience filter never waits for the proxy, on All guides or Search.
    expect(runsProxy("/articles?audience=students")).toBe(false);
    expect(runsProxy("/search?q=wifi&audience=faculty-staff")).toBe(false);
  });

  it("leaves robots.txt, the sitemap and the share image alone, so they never get the proxy's not-found rewrite", () => {
    for (const path of ["/robots.txt", "/sitemap.xml", "/opengraph-image"]) {
      expect(runsProxy(path), path).toBe(false);
      expect(runsProxy(`${path}?utm_source=crawler`), path).toBe(false);
    }
  });

  it("leaves the banner's alert refresh alone", () => {
    expect(runsProxy("/api/site-alerts")).toBe(false);
  });

  it("skips router prefetches", () => {
    for (const path of ["/articles/reset-password", "/topics/accounts", "/getting-started/faculty-and-staff"]) {
      expect(runsProxy(path, { rsc: "1", "next-router-prefetch": "1" }), path).toBe(false);
    }
  });

  it("still checks a page request that only claims to be a prefetch", () => {
    for (const path of ["/articles/made-up", "/topics/made-up"]) {
      expect(runsProxy(path, { "next-router-prefetch": "1" }), path).toBe(true);
    }
  });
});

describe("old All guides topic links", () => {
  const visit = (path: string) => proxy(new NextRequest(new URL(path, "https://kb.newhaven.edu")));

  it("send /articles?topic=<slug> on to the topic's page for good, without the topic parameter", async () => {
    const response = await visit("/articles?topic=printing");
    expect(response.status).toBe(308);
    expect(response.headers.get("location")).toBe("https://kb.newhaven.edu/topics/printing");
  });

  it("keep any other query and encode the slug", async () => {
    const response = await visit("/articles?utm_source=news&topic=wi-fi%20%26%20network");
    expect(response.headers.get("location")).toBe("https://kb.newhaven.edu/topics/wi-fi%20%26%20network?utm_source=news");
  });

  it("keep the Audience filter when an old topic link is sent on", async () => {
    const response = await visit("/articles?topic=printing&audience=students");
    expect(response.headers.get("location")).toBe("https://kb.newhaven.edu/topics/printing?audience=students");
  });

  it("use the first of repeated topics", async () => {
    expect((await visit("/articles?topic=printing&topic=accounts")).headers.get("location")).toBe("https://kb.newhaven.edu/topics/printing");
  });

  it("leave an empty topic on the All guides page", async () => {
    const response = await visit("/articles?topic=");
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it.each(["..", "%2E%2E", ".", "%2e"])("give a dot-segment topic (%s) a 404, not a lasting redirect to another page", async (topic) => {
    const response = await visit(`/articles?topic=${topic}&x=1`);
    expect(response.status).not.toBe(308);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-rewrite")).toBe("https://kb.newhaven.edu/_kb-not-found");
  });

  it("still send other odd topics to their own (missing) topic page in one path segment", async () => {
    expect((await visit("/articles?topic=...")).headers.get("location")).toBe("https://kb.newhaven.edu/topics/...");
    expect((await visit("/articles?topic=a%2F..")).headers.get("location")).toBe("https://kb.newhaven.edu/topics/a%2F..");
  });
});

describe("slugs no page can have", () => {
  const visit = (path: string) => proxy(new NextRequest(new URL(path, "https://kb.newhaven.edu")));

  it.each(["/articles/sample-published%00", "/articles/a%00b", "/topics/%00", "/getting-started/%00"])(
    "give %s a real 404 without looking it up",
    async (path) => {
      vi.mocked(queryLookupRows).mockClear();
      const response = await visit(path);
      expect(response.headers.get("x-middleware-rewrite")).toBe("https://kb.newhaven.edu/_kb-not-found");
      expect(response.headers.get("x-middleware-next")).toBeNull();
      expect(queryLookupRows).not.toHaveBeenCalled();
    },
  );

  it("look pages up with the same conditions as the pages themselves", async () => {
    vi.mocked(queryLookupRows).mockClear();
    await visit("/articles/made-up");
    await visit("/getting-started/made-up");
    const [[article], [group]] = vi.mocked(queryLookupRows).mock.calls;
    expect(article).toContain(PUBLISHED_ARTICLE_BY_SLUG);
    expect(group).toContain(LOCAL_GETTING_STARTED_GROUP_BY_SLUG);
  });

  it("still look up an ordinary slug", async () => {
    vi.mocked(queryLookupRows).mockClear();
    const response = await visit("/topics/made-up");
    expect(queryLookupRows).toHaveBeenCalledOnce();
    expect(response.headers.get("x-middleware-rewrite")).toBe("https://kb.newhaven.edu/_kb-not-found");
  });
});
