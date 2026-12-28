import type { ResolvingMetadata } from "next";

/** The share image as the root segment resolves it, which pages carry into their own Open Graph tags. */
export const shareImage = { url: "https://kb.newhaven.edu/opengraph-image?abc123", width: 1200, height: 630, type: "image/png" };

/** A parent segment's resolved metadata, as Next.js passes generateMetadata its second argument. */
export function parentMetadata(images: unknown[] = [shareImage]) {
  return Promise.resolve({ openGraph: { images } }) as unknown as ResolvingMetadata;
}

/** The Open Graph fields every public page shares. */
export const siteOpenGraph = { siteName: "University of New Haven Knowledge Base", type: "website", locale: "en_US" };
