import { ImageResponse } from "next/og";
import { SITE_DESCRIPTION, SITE_NAME, SITE_ORIGIN, UNIVERSITY_NAME } from "@/lib/site-links";

// The share image for every public page: the one Teams, Outlook, Slack and social sites show with a
// link. Next.js builds it once at build time (no request data, no database) and serves it at
// /opengraph-image. Pages keep it through pagePreview() in lib/link-previews.ts; the admin area has
// no link previews.
//
// The text uses Geist Regular, which next/og bundles as its default font: the site's own Geist in
// app/fonts is WOFF2, which the image renderer can't read, so it falls back to that same typeface
// in its one weight. Colours are the header's navy tile and gold icon and the home page hero's
// navy gradient (app/globals.css). Nothing but text and the header's book icon, so there's no
// logo to keep in step with the University's.

export const alt = `${SITE_NAME}. ${SITE_DESCRIPTION}`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const navy = "#1c2b48"; // --color-unh-primary
const heroEnd = "#233b60"; // --kb-hero-end
const gold = "#ffcc33"; // --color-unh-secondary
const lightText = "#e1e9f7"; // the hero's intro text

// Heroicons' 24px outline book, as in the site header's home link.
const bookPath =
  "M12 6.042A8.967 8.967 0 0 0 6 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 0 1 6 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 0 1 6-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0 0 18 18a8.967 8.967 0 0 0-6 2.292m0-14.25v14.25";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "80px 88px",
          color: "#ffffff",
          backgroundColor: navy,
          backgroundImage: `linear-gradient(115deg, ${navy} 15%, ${heroEnd})`,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 104,
              height: 104,
              borderRadius: 26,
              backgroundColor: gold,
            }}
          >
            <svg width="60" height="60" viewBox="0 0 24 24" fill="none" stroke={navy} strokeWidth="1.5">
              <path d={bookPath} strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: 34, color: gold, letterSpacing: "-0.01em" }}>{UNIVERSITY_NAME}</div>
            <div style={{ fontSize: 64, lineHeight: 1.1, letterSpacing: "-0.03em" }}>Knowledge Base</div>
          </div>
        </div>

        {/* One box per word, so the line breaks only between words and never splits "Wi-Fi" after its hyphen. */}
        <div style={{ display: "flex", flexWrap: "wrap", columnGap: 12, fontSize: 44, lineHeight: 1.3, color: lightText, maxWidth: 940, letterSpacing: "-0.015em" }}>
          {SITE_DESCRIPTION.split(" ").map((word, index) => <span key={index}>{word}</span>)}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <div style={{ width: 72, height: 8, borderRadius: 8, backgroundColor: gold }} />
          <div style={{ fontSize: 28, color: lightText }}>{new URL(SITE_ORIGIN).host}</div>
        </div>
      </div>
    ),
    size,
  );
}
