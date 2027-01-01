import { describe, expect, it } from "vitest";
import { isArticleImageId, localArticleImageId, siteArticleImageSrc, validArticleImageSrc } from "@/lib/article-media";
import { articleImageIds, detectArticleImageType } from "@/lib/article-media-server";

const id = "0b5f2a7c-1d2e-4f30-9a8b-112233445566";

describe("validArticleImageSrc", () => {
  it("accepts HTTPS URLs and uploaded images", () => {
    expect(validArticleImageSrc("https://example.com/a.png")).toBe(true);
    expect(validArticleImageSrc("HTTPS://EXAMPLE.COM/A.PNG")).toBe(true);
    expect(validArticleImageSrc(`/api/article-images/${id}`)).toBe(true);
  });

  it("rejects other schemes", () => {
    for (const src of [
      "http://example.com/a.png",
      "//example.com/a.png",
      "data:image/png;base64,iVBORw0KGgo=",
      "javascript:alert(1)",
      "ftp://example.com/a.png",
      "a.png",
      "https://",
    ]) {
      expect(validArticleImageSrc(src), src).toBe(false);
    }
  });

  it("only allows site-relative paths to uploaded images", () => {
    for (const src of [
      "/admin",
      "/api/article-images/",
      `/api/article-images/${id.toUpperCase()}`,
      `/api/article-images/${id}/extra`,
      `/api/article-images/${id}?x=1`,
      "/api/article-images/../admin",
    ]) {
      expect(validArticleImageSrc(src), src).toBe(false);
    }
  });

  it("rejects credentials, whitespace, control characters and backslashes", () => {
    for (const src of [
      "https://user:pass@example.com/a.png",
      "https://user@example.com/a.png",
      "https://example.com/a b.png",
      "https://example.com/a.png\n",
      "https://example.com/\u0000.png",
      "https://example.com/\u007f.png",
      "https://example.com/\u0085.png",
      "https://example.com\\a.png",
      "https://example.com/\uD800.png",
      `https://example.com/${"a".repeat(2048)}`,
    ]) {
      expect(validArticleImageSrc(src), JSON.stringify(src)).toBe(false);
    }
  });

  it("rejects non-strings", () => {
    expect(validArticleImageSrc(undefined)).toBe(false);
    expect(validArticleImageSrc(null)).toBe(false);
    expect(validArticleImageSrc(42)).toBe(false);
  });
});

describe("siteArticleImageSrc", () => {
  const site = "https://kb.newhaven.edu";

  it("stores an uploaded image's full address on this site as its path", () => {
    for (const src of [
      `https://kb.newhaven.edu/api/article-images/${id}`,
      `HTTPS://KB.NEWHAVEN.EDU/api/article-images/${id}`,
      `https://kb.newhaven.edu:443/api/article-images/${id}`,
      `https://kb.newhaven.edu./api/article-images/${id}`,
    ]) {
      expect(siteArticleImageSrc(src, site), src).toBe(`/api/article-images/${id}`);
    }
    // A development site runs on http.
    expect(siteArticleImageSrc(`http://localhost:3000/api/article-images/${id}`, "http://localhost:3000"))
      .toBe(`/api/article-images/${id}`);
  });

  it("refuses any other address on this site, whatever the port", () => {
    for (const src of [
      "https://kb.newhaven.edu/api/admin/content-transfer?scope=all",
      "https://kb.newhaven.edu/admin",
      "https://kb.newhaven.edu:8443/admin",
      "https://kb.newhaven.edu./api/admin/content-transfer",
      `https://kb.newhaven.edu/api/article-images/${id}?scope=all`,
      `https://kb.newhaven.edu/api/article-images/${id}#x`,
      `https://kb.newhaven.edu/api/article-images/${id.toUpperCase()}`,
      `https://kb.newhaven.edu/api/article-images/${id}/extra`,
      `https://user@kb.newhaven.edu/api/article-images/${id}`,
      `http://kb.newhaven.edu/api/article-images/${id}`,
    ]) {
      expect(siteArticleImageSrc(src, site), src).toBeNull();
    }
  });

  it("leaves other hosts, relative paths and unparseable values to validArticleImageSrc", () => {
    for (const src of [
      "https://example.com/a.png",
      `https://cdn.kb.newhaven.edu/api/article-images/${id}`,
      `/api/article-images/${id}`,
      "/admin",
      "https://",
      "data:image/png;base64,AA==",
    ]) {
      expect(siteArticleImageSrc(src, site), src).toBe(src);
    }
    expect(siteArticleImageSrc("https://kb.newhaven.edu/admin", null)).toBe("https://kb.newhaven.edu/admin");
    expect(siteArticleImageSrc("https://kb.newhaven.edu/admin", "")).toBe("https://kb.newhaven.edu/admin");
  });
});

describe("uploaded image IDs", () => {
  it("accepts lowercase UUIDs only", () => {
    expect(isArticleImageId(id)).toBe(true);
    expect(isArticleImageId(id.toUpperCase())).toBe(false);
    expect(isArticleImageId(`${id}0`)).toBe(false);
    expect(isArticleImageId(1)).toBe(false);
  });

  it("reads the ID from an uploaded image path", () => {
    expect(localArticleImageId(`/api/article-images/${id}`)).toBe(id);
    expect(localArticleImageId(`https://kb.newhaven.edu/api/article-images/${id}`)).toBeNull();
    expect(localArticleImageId("/api/article-images/not-an-id")).toBeNull();
    expect(localArticleImageId(undefined)).toBeNull();
  });

  it("collects each uploaded image once, at any depth", () => {
    const other = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
    const body = {
      type: "doc",
      content: [
        { type: "image", attrs: { src: `/api/article-images/${id}` } },
        { type: "image", attrs: { src: "https://example.com/a.png" } },
        {
          type: "articleTabs",
          content: [{
            type: "articleTab",
            content: [
              { type: "image", attrs: { src: `/api/article-images/${other}` } },
              { type: "image", attrs: { src: `/api/article-images/${id}` } },
            ],
          }],
        },
        // Only image nodes count.
        { type: "paragraph", attrs: { src: `/api/article-images/${other}` } },
      ],
    };
    expect(articleImageIds(body).sort()).toEqual([id, other].sort());
    expect(articleImageIds({ type: "doc" })).toEqual([]);
  });
});

describe("detectArticleImageType", () => {
  const bytes = (...values: (number | string)[]) =>
    Buffer.concat(values.map((value) => typeof value === "string" ? Buffer.from(value, "latin1") : Buffer.from([value])));

  it("recognizes PNG, JPEG, GIF and WebP signatures", () => {
    expect(detectArticleImageType(bytes(0x89, "PNG\r\n\x1a\n", 0))).toBe("image/png");
    expect(detectArticleImageType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(detectArticleImageType(bytes("GIF87a"))).toBe("image/gif");
    expect(detectArticleImageType(bytes("GIF89a"))).toBe("image/gif");
    expect(detectArticleImageType(bytes("RIFF", 0, 0, 0, 0, "WEBPVP8 "))).toBe("image/webp");
  });

  it("returns null for anything else", () => {
    expect(detectArticleImageType(Buffer.alloc(0))).toBeNull();
    expect(detectArticleImageType(bytes("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
    expect(detectArticleImageType(bytes(0x89, "PNG"))).toBeNull();
    expect(detectArticleImageType(bytes("RIFF", 0, 0, 0, 0, "WAVE"))).toBeNull();
  });
});
