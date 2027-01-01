import { hasAnyControlCharacter } from "@/lib/form-fields";

export const articleImageMaxBytes = 5 * 1024 * 1024;
export const articleImageMaxMiB = articleImageMaxBytes / (1024 * 1024);
export const articleImageAltMaxLength = 250;
export const articleImageAccept = "image/png,image/jpeg,image/gif,image/webp";
const imagePathPrefix = "/api/article-images/";
const imageIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

export function isArticleImageId(value: unknown): value is string {
  return typeof value === "string" && imageIdPattern.test(value);
}

export function localArticleImageId(src: unknown) {
  if (typeof src !== "string" || !src.startsWith(imagePathPrefix)) return null;
  const id = src.slice(imagePathPrefix.length);
  return isArticleImageId(id) ? id : null;
}

function siteHost(url: URL) {
  return url.hostname.replace(/\.$/, "");
}

/**
 * Returns the src to store for an image. An uploaded image linked by its full address on this site
 * becomes its path, which is what cleanup, export and the public image route look for. Any other
 * address on this site returns null, so content can't point images at other app routes. Cookies
 * ignore the port, so every address on this site's host counts.
 */
export function siteArticleImageSrc(src: string, siteOrigin: string | null | undefined): string | null {
  if (!siteOrigin || !/^https?:\/\//i.test(src)) return src;
  let url: URL;
  let site: URL;
  try {
    url = new URL(src);
    site = new URL(siteOrigin);
  } catch {
    return src;
  }
  if (!url.hostname || siteHost(url) !== siteHost(site)) return src;

  const path = `${url.pathname}${url.search}${url.hash}`;
  const scheme = url.protocol === "https:" || url.protocol === site.protocol;
  return scheme && !url.username && !url.password && localArticleImageId(path) !== null ? path : null;
}

export function validArticleImageSrc(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048 || !value.isWellFormed()
    || /[\s\\]/.test(value) || hasAnyControlCharacter(value)) return false;

  // Site-relative images must be uploaded ones, so content can't point at other app routes.
  if (value.startsWith("/")) return localArticleImageId(value) !== null;
  if (!/^https:\/\//i.test(value)) return false;

  try {
    const url = new URL(value);
    return !!url.hostname && !url.username && !url.password;
  } catch {
    return false;
  }
}
