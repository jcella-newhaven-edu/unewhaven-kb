import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-links";

/**
 * /robots.txt: crawl the public site and guide images, but not the rest of the API, and find
 * every guide in the sitemap. It is the same on every stack and built once, with no database.
 * Dev is internal-only, so no crawler reaches it, and a rule that changed with the host or an
 * environment variable could hide production from search engines if it were set wrong.
 *
 * Guide images are served from /api/article-images/, so that path is allowed; crawlers apply the
 * longest matching rule, so it wins over the /api/ disallow. /admin is left crawlable on purpose:
 * crawlers have to fetch it to see the noindex that app/admin/layout.ts sends. If it were
 * disallowed, a search engine could still list https://kb.newhaven.edu/admin, which the footer
 * links to, as a bare link with no snippet.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: ["/", "/api/article-images/"], disallow: "/api/" },
    sitemap: siteUrl("/sitemap.xml"),
  };
}
