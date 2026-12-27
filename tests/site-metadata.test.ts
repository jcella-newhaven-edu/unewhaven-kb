import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { metadata as adminMetadata } from "@/app/admin/layout";
import { metadata } from "@/app/layout";
import robots from "@/app/robots";
import { SITE_DESCRIPTION, SITE_ORIGIN, siteUrl } from "@/lib/site-links";

// Next.js compiles next/font calls at build time; outside it the loader isn't a function.
vi.mock("next/font/local", () => ({ default: () => ({ variable: "font-geist" }) }));

describe("the site's address", () => {
  it("is the production hostname over https", () => {
    expect(SITE_ORIGIN).toBe("https://kb.newhaven.edu");
    expect(siteUrl("/")).toBe("https://kb.newhaven.edu/");
    expect(siteUrl("/topics/wi-fi%20%26%20network")).toBe("https://kb.newhaven.edu/topics/wi-fi%20%26%20network");
  });
});

describe("site-wide metadata", () => {
  it("resolves relative URLs against the production site", () => {
    expect(String(metadata.metadataBase)).toBe("https://kb.newhaven.edu/");
  });

  it("describes the site with the home page's intro line", () => {
    expect(metadata.description).toBe("Guides for your University account, campus Wi-Fi, printing, and classroom technology.");
    expect(metadata.description).toBe(SITE_DESCRIPTION);
    // The home page shows the same constant, so the two can't drift apart.
    expect(readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8")).toContain("{SITE_DESCRIPTION}");
  });

  it("keeps the admin area out of search results", () => {
    expect(adminMetadata.robots).toEqual({ index: false, follow: false });
  });
});

describe("robots.txt", () => {
  it("lets crawlers in, including guide images and the admin area's noindex, but not the rest of the API", () => {
    expect(robots()).toEqual({
      rules: { userAgent: "*", allow: ["/", "/api/article-images/"], disallow: "/api/" },
      sitemap: "https://kb.newhaven.edu/sitemap.xml",
    });
  });
});
