// Structured data (JSON-LD, schema.org) for public pages: it tells search engines what a page is
// and where it sits, so results can show the topic path instead of the bare address.

import { guideHref, topicHref } from "@/lib/browse-links";
import { audienceName, type ArticleAudience } from "@/lib/article-audience";
import { SITE_NAME, UNIVERSITY_NAME, siteUrl } from "@/lib/site-links";

type ArticleFacts = {
  slug: string;
  title: string;
  summary: string;
  updated: Date;
  /** When the article was first published, or null when that isn't recorded. */
  publishedAt: Date | null;
  /** Who it's written for. Left out of the data for everyone, as the page shows no label then. */
  audience?: ArticleAudience;
};

/**
 * When the article was first published, for link previews and structured data, or null when that
 * isn't recorded or is later than its last update, which only an import from another copy can cause.
 */
export function publishedDate({ publishedAt, updated }: Pick<ArticleFacts, "publishedAt" | "updated">) {
  return publishedAt && publishedAt <= updated ? publishedAt : null;
}

/**
 * An article page's structured data: a BreadcrumbList with the same path as the page's breadcrumb
 * (Home, the topic, the subtopic if any, then the article) and a TechArticle. The publisher is the
 * University, as the footer names it. datePublished is left out when publishedDate() has none.
 * A guide for students or for faculty and staff names them as its audience (a schema.org Audience
 * with the audienceType the page's label uses); a guide for everyone has none.
 */
export function articleStructuredData(article: ArticleFacts, trail: readonly { slug: string; title: string }[]) {
  const url = siteUrl(guideHref(article.slug));
  const crumbs = [
    { name: "Home", item: siteUrl("/") },
    ...trail.map((topic) => ({ name: topic.title, item: siteUrl(topicHref(topic.slug)) })),
    { name: article.title, item: url },
  ];
  const published = publishedDate(article);

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: crumbs.map((crumb, index) => ({ "@type": "ListItem", position: index + 1, ...crumb })),
      },
      {
        "@type": "TechArticle",
        headline: article.title,
        ...(article.summary && { description: article.summary }),
        url,
        mainEntityOfPage: url,
        ...(published && { datePublished: published.toISOString() }),
        dateModified: article.updated.toISOString(),
        ...(article.audience && article.audience !== "everyone" && {
          audience: { "@type": "Audience", audienceType: audienceName(article.audience) },
        }),
        inLanguage: "en-US",
        isPartOf: { "@type": "WebSite", name: SITE_NAME, url: siteUrl("/") },
        publisher: { "@type": "Organization", name: UNIVERSITY_NAME },
      },
    ],
  };
}

/**
 * JSON for a <script type="application/ld+json"> element. JSON.stringify alone would let text such
 * as an article title containing "</script>" end the element early and inject markup, so "<", ">"
 * and "&" are written as JSON \u escapes, which parse back to the same characters. U+2028 and
 * U+2029 are escaped too, as they are for inline JSON anywhere.
 */
export function jsonLdText(data: unknown) {
  return JSON.stringify(data).replace(/[<>&\u2028\u2029]/g, (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`);
}
