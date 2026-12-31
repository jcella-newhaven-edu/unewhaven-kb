import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { metadata as adminMetadata } from "@/app/admin/layout";
import { generateMetadata as articleMetadata } from "@/app/articles/[slug]/page";
import { metadata as rootMetadata } from "@/app/layout";
import OpenGraphImage, { alt, contentType, size } from "@/app/opengraph-image";
import { generateMetadata as homeMetadata } from "@/app/page";
import JsonLd from "@/components/JsonLd";
import { getArticle, type PublishedArticle } from "@/lib/data/articles";
import { pagePreview } from "@/lib/link-previews";
import { articleStructuredData, jsonLdText, publishedDate } from "@/lib/structured-data";
import { parentMetadata, shareImage, siteOpenGraph } from "./link-preview-parent";

// Next.js compiles next/font calls at build time; outside it the loader isn't a function.
vi.mock("next/font/local", () => ({ default: () => ({ variable: "font-geist" }) }));
vi.mock("next/server", () => ({ connection: vi.fn(async () => undefined) }));
const REDIRECT = vi.hoisted(() => new Error("NEXT_REDIRECT (test)"));
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  permanentRedirect: vi.fn(() => { throw REDIRECT; }),
}));
vi.mock("@/lib/data/articles", () => ({ getArticle: vi.fn(), getRelatedGuides: vi.fn(), readingMinutes: vi.fn() }));
vi.mock("@/lib/data/topics", () => ({ getTopicTrail: vi.fn(), getTopics: vi.fn() }));

const article = {
  slug: "reset-your-password",
  title: "Reset your password",
  summary: "Placeholder summary of the guide.",
  topicSlug: "resets",
  topicSlugs: ["resets"],
  body: { type: "doc", content: [] },
  bodyText: "",
  published: true,
  audience: "everyone",
  updated: new Date("2026-12-20T15:30:00Z"),
  publishedAt: new Date("2026-11-02T09:00:00Z"),
} satisfies PublishedArticle;

const trail = [
  { slug: "accounts", title: "Accounts & Passwords" },
  { slug: "resets", title: "Password resets" },
];

const metadataFor = (slug: string) =>
  articleMetadata({ params: Promise.resolve({ slug }), searchParams: Promise.resolve({}) }, parentMetadata());

beforeEach(() => {
  vi.mocked(getArticle).mockReset().mockResolvedValue(article);
});

describe("site-wide link previews", () => {
  it("name the site as the header does and use the large share image card", () => {
    expect(rootMetadata.openGraph).toEqual(siteOpenGraph);
    expect(rootMetadata.twitter).toEqual({ card: "summary_large_image" });
  });

  it("are turned off in the admin area, which stays out of search results", () => {
    expect(adminMetadata).toMatchObject({ robots: { index: false, follow: false }, openGraph: null, twitter: null });
  });
});

describe("the home page's metadata", () => {
  it("keeps the site's title and description and adds the canonical address and link preview", async () => {
    expect(await homeMetadata({ params: Promise.resolve({}), searchParams: Promise.resolve({}) }, parentMetadata())).toEqual({
      alternates: { canonical: "/" },
      openGraph: { ...siteOpenGraph, images: [shareImage], url: "/" },
    });
  });
});

describe("pagePreview", () => {
  it("leaves images out when the parent has none, so a share image in the page's own segment still applies", async () => {
    const preview = await pagePreview(parentMetadata([]), { url: "/topics" });
    expect(preview.openGraph).not.toHaveProperty("images");
    expect(preview).toEqual({ alternates: { canonical: "/topics" }, openGraph: { ...siteOpenGraph, url: "/topics" } });
  });
});

describe("an article page's metadata", () => {
  it("previews the article with its summary, dates, canonical address and the share image", async () => {
    expect(await metadataFor("reset-your-password")).toEqual({
      title: "Reset your password",
      description: "Placeholder summary of the guide.",
      alternates: { canonical: "/articles/reset-your-password" },
      openGraph: {
        ...siteOpenGraph,
        images: [shareImage],
        type: "article",
        url: "/articles/reset-your-password",
        title: "Reset your password",
        description: "Placeholder summary of the guide.",
        modifiedTime: "2026-12-20T15:30:00.000Z",
        publishedTime: "2026-11-02T09:00:00.000Z",
      },
    });
  });

  it("leaves out the description and published time when there are none", async () => {
    vi.mocked(getArticle).mockResolvedValue({ ...article, summary: "", publishedAt: null });
    const metadata = await metadataFor("reset-your-password");
    // An empty description would replace the site's, which the layout gives pages without their own.
    expect(metadata).not.toHaveProperty("description");
    const { openGraph } = metadata;
    expect(openGraph).toMatchObject({ type: "article", modifiedTime: "2026-12-20T15:30:00.000Z" });
    expect(openGraph).not.toHaveProperty("description");
    expect(openGraph).not.toHaveProperty("publishedTime");
  });

  it("encodes the URL slug in the canonical address", async () => {
    vi.mocked(getArticle).mockResolvedValue({ ...article, slug: "wi-fi & more" });
    expect(await metadataFor("wi-fi & more")).toMatchObject({
      alternates: { canonical: "/articles/wi-fi%20%26%20more" },
      openGraph: { url: "/articles/wi-fi%20%26%20more" },
    });
  });

  it("redirects an old URL slug and is empty for an unknown article", async () => {
    vi.mocked(getArticle).mockResolvedValue(article);
    await expect(metadataFor("old-slug")).rejects.toBe(REDIRECT);
    vi.mocked(getArticle).mockResolvedValue(null);
    expect(await metadataFor("missing")).toEqual({});
  });
});

describe("an article's structured data", () => {
  it("has the breadcrumb path and the article, published by the University", () => {
    expect(articleStructuredData(article, trail)).toEqual({
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Home", item: "https://kb.newhaven.edu/" },
            { "@type": "ListItem", position: 2, name: "Accounts & Passwords", item: "https://kb.newhaven.edu/topics/accounts" },
            { "@type": "ListItem", position: 3, name: "Password resets", item: "https://kb.newhaven.edu/topics/resets" },
            { "@type": "ListItem", position: 4, name: "Reset your password", item: "https://kb.newhaven.edu/articles/reset-your-password" },
          ],
        },
        {
          "@type": "TechArticle",
          headline: "Reset your password",
          description: "Placeholder summary of the guide.",
          url: "https://kb.newhaven.edu/articles/reset-your-password",
          mainEntityOfPage: "https://kb.newhaven.edu/articles/reset-your-password",
          datePublished: "2026-11-02T09:00:00.000Z",
          dateModified: "2026-12-20T15:30:00.000Z",
          inLanguage: "en-US",
          isPartOf: { "@type": "WebSite", name: "University of New Haven Knowledge Base", url: "https://kb.newhaven.edu/" },
          publisher: { "@type": "Organization", name: "University of New Haven" },
        },
      ],
    });
  });

  it("has Home, the topic and the article for a guide in a top-level topic", () => {
    const [breadcrumbs] = articleStructuredData(article, trail.slice(0, 1))["@graph"];
    expect(breadcrumbs.itemListElement?.map(({ name }) => name)).toEqual(["Home", "Accounts & Passwords", "Reset your password"]);
  });

  it("leaves out the description and published date when there are none", () => {
    const [, techArticle] = articleStructuredData({ ...article, summary: "", publishedAt: null }, trail)["@graph"];
    expect(techArticle).not.toHaveProperty("description");
    expect(techArticle).not.toHaveProperty("datePublished");
  });

  it("only gives a published date that isn't after the last update", () => {
    expect(publishedDate(article)).toEqual(article.publishedAt);
    expect(publishedDate({ ...article, publishedAt: article.updated })).toEqual(article.updated);
    expect(publishedDate({ ...article, publishedAt: new Date("2026-12-21T00:00:00Z") })).toBeNull();
    expect(publishedDate({ ...article, publishedAt: null })).toBeNull();
  });
});

describe("JSON-LD text", () => {
  const hostile = { headline: "A </script><script>alert(1)</script> & <!-- guide -->", note: "line\u2028break\u2029end" };

  it("can't close its script element or open a comment, and parses back to the same data", () => {
    const text = jsonLdText(hostile);
    expect(text).not.toMatch(/[<>&\u2028\u2029]/);
    expect(text).toContain("\\u003c/script\\u003e");
    expect(text).toContain("\\u0026");
    expect(text).toContain("\\u2028");
    expect(JSON.parse(text)).toEqual(hostile);
  });

  it("renders as one data block with the escaped JSON", () => {
    const html = renderToStaticMarkup(createElement(JsonLd, { data: hostile }));
    expect(html).toBe(`<script type="application/ld+json">${jsonLdText(hostile)}</script>`);
    expect(html.match(/<\/script/g)).toHaveLength(1);
    expect(JSON.parse(html.replace(/^<script[^>]*>|<\/script>$/g, ""))).toEqual(hostile);
  });
});

describe("the share image", () => {
  it("is a 1200 × 630 PNG described by the site's name and tagline", () => {
    expect(size).toEqual({ width: 1200, height: 630 });
    expect(contentType).toBe("image/png");
    expect(alt).toBe("University of New Haven Knowledge Base. Guides for your University account, campus Wi-Fi, printing, and classroom technology.");
  });

  it("renders a PNG of that size", async () => {
    const response = OpenGraphImage();
    expect(response.headers.get("content-type")).toBe("image/png");
    const png = Buffer.from(await response.arrayBuffer());
    // The PNG signature, then the IHDR chunk with the width and height.
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(png.toString("ascii", 12, 16)).toBe("IHDR");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  }, 30_000);
});
