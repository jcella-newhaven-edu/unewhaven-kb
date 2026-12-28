// What a shared link to a public page shows in Teams, Outlook, Slack and social sites: Open Graph
// and Twitter card tags, plus the canonical address search engines should list.

import type { Metadata, ResolvingMetadata } from "next";
import { SITE_NAME } from "@/lib/site-links";

type OpenGraph = NonNullable<Metadata["openGraph"]>;

/**
 * The Open Graph fields every public page shares. The root layout sets them, and pages that set
 * Open Graph fields of their own include them, because Next.js replaces a parent's openGraph
 * object whole instead of merging it.
 */
export const SITE_OPEN_GRAPH = { siteName: SITE_NAME, type: "website", locale: "en_US" } as const satisfies OpenGraph;

/** The Twitter card every public page uses: the large share image, with the page's title and description. */
export const SITE_TWITTER = { card: "summary_large_image" } as const satisfies NonNullable<Metadata["twitter"]>;

// Omit for each Open Graph type, so type: "article" still allows modifiedTime.
type OmitEach<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** The fields a page adds for its own preview. url is the page's path, such as "/topics/printing". */
type PagePreview = OmitEach<OpenGraph, "url" | "siteName" | "locale" | "images"> & { url: string };

/**
 * A public page's canonical address and Open Graph tags: the site's shared fields, the page's own,
 * and the share image from app/opengraph-image.tsx. That image is file-based metadata, which Next.js
 * drops when a page sets openGraph without images, so it is carried over from the parent segment's
 * resolved metadata. When the parent has none, images is left out, so a file-based image in the
 * page's own segment would still apply. Relative paths resolve against metadataBase, the production
 * site. The Twitter card needs nothing here: Next.js fills its title, description and image from
 * these tags.
 */
export async function pagePreview(parent: ResolvingMetadata, page: PagePreview): Promise<Pick<Metadata, "alternates" | "openGraph">> {
  const images = (await parent).openGraph?.images;
  return {
    alternates: { canonical: page.url },
    openGraph: { ...SITE_OPEN_GRAPH, ...(images?.length ? { images } : {}), ...page },
  };
}
