/**
 * The digest Next.js gives a server error, which the error pages show as a reference the server
 * log can be searched for, or undefined when there is none, as for an error in the browser.
 */
export function errorDigest(error: unknown) {
  return error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : undefined;
}
