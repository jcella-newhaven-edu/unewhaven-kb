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

  it("never checks the All guides page, whatever its query", () => {
    expect(runsProxy("/articles?topic=printing")).toBe(false);
    expect(runsProxy("/articles?topic=printing", { rsc: "1" })).toBe(false);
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

  it("checks admin pages with a slug or id for malformed addresses, prefetches too, and no other admin page", () => {
    for (const path of ["/admin/articles/%E0%A4%A", "/admin/topics/accounts", "/admin/users/12", "/admin/alerts/new"]) {
      expect(runsProxy(path), path).toBe(true);
      expect(runsProxy(path, { rsc: "1", "next-router-prefetch": "1" }), path).toBe(true);
    }
    for (const path of ["/admin", "/admin/articles", "/admin/articles/reset-password/history"]) {
      expect(runsProxy(path), path).toBe(false);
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

describe("the All guides page", () => {
  const visit = (path: string) => proxy(new NextRequest(new URL(path, "https://kb.newhaven.edu")));

  it.each(["/articles", "/articles?topic=printing", "/articles?topic=printing&audience=students"])(
    "lets %s through unchanged, without a lookup, even if the proxy is asked",
    async (path) => {
      vi.mocked(queryLookupRows).mockClear();
      const response = await visit(path);
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBeNull();
      expect(response.headers.get("x-middleware-next")).toBe("1");
      expect(queryLookupRows).not.toHaveBeenCalled();
    },
  );
});

describe("admin pages", () => {
  const visit = (path: string) => proxy(new NextRequest(new URL(path, "https://kb.newhaven.edu")));

  it.each(["/admin/articles/reset-password", "/admin/topics/made-up", "/admin/users/12", "/admin/articles/new", "/admin/articles/caf%C3%A9"])(
    "let %s through without a lookup: the page checks what exists, and who may see it",
    async (path) => {
      vi.mocked(queryLookupRows).mockClear();
      const response = await visit(path);
      expect(response.headers.get("x-middleware-next")).toBe("1");
      expect(response.headers.get("x-middleware-rewrite")).toBeNull();
      expect(queryLookupRows).not.toHaveBeenCalled();
    },
  );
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

  it.each([
    "/articles/%E0%A4%A",
    "/topics/%E0%A4%A",
    "/getting-started/%E0%A4%A",
    "/articles/100%",
    "/admin/articles/%E0%A4%A",
    "/admin/topics/%E0%A4%A",
    "/admin/users/%E0%A4%A",
    "/admin/articles/a%00b",
  ])("give %s, which no page can decode or have, the not-found page without looking it up", async (path) => {
    vi.mocked(queryLookupRows).mockClear();
    const response = await visit(path);
    expect(response.headers.get("x-middleware-rewrite")).toBe("https://kb.newhaven.edu/_kb-not-found");
    expect(response.headers.get("x-middleware-next")).toBeNull();
    expect(queryLookupRows).not.toHaveBeenCalled();
  });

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
