import { jsonLdText } from "@/lib/structured-data";

/**
 * Structured data for search engines, as a plain <script type="application/ld+json">. The browser
 * never runs it: a script with a type other than JavaScript is a data block, so the
 * Content-Security-Policy's script rules don't apply to it, today (no script-src) or if a
 * nonce-based script-src is added later; a nonce here would do no harm, but isn't needed.
 * The JSON is escaped so text in it can't close the element.
 */
export default function JsonLd({ data }: { data: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(data) }} />;
}
