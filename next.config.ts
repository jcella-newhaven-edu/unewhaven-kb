import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { HTML_LIMITED_BOT_UA_RE } from "next/dist/shared/lib/router/utils/html-bots";
import packageJson from "./package.json";
import { readChangelog, resolveBuildInfo, resolveVersion } from "./lib/resolve-build-info";

// Headers set here take precedence over the same headers set by route handlers.
const sitePolicy = "frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'";
const imagePolicy = "default-src 'none'; sandbox; frame-ancestors 'none'";

// User agents that get a page's metadata (title, preview tags, canonical link) in <head>. Article,
// topic and Getting started group pages resolve their metadata at request time, so Next.js streams
// it into <body> for everyone else, and it stays there after hydration. Next.js's own list covers
// most preview services (Teams' SkypeUriPreview, Slackbot, facebookexternalhit, LinkedInBot,
// Twitterbot) and Bingbot; setting this option replaces that list, so it's kept and extended.
// Googlebot: Google ignores a rel=canonical outside <head>, even though it reads the other streamed
// tags. Mastodon: its servers fetch previews without running scripts. A matched request skips the
// prerendered shell and waits for the metadata, which reads the cached article or topic, so the
// list stays to crawlers and previewers rather than everyone (/.*/ would make every page,
// the home page included, render per request).
const htmlLimitedBots = new RegExp(`${HTML_LIMITED_BOT_UA_RE.source}|Googlebot|Mastodon`, "i");

// The app uses none of these browser features, so no page or embedded frame may ask for them.
// List only features current browsers recognise: Chrome logs a warning on every page for one it
// doesn't, as it does for browsing-topics since it dropped the Topics API.
const permissionsPolicy = [
  "camera=()",
  "microphone=()",
  "geolocation=()",
  "payment=()",
  "usb=()",
  "serial=()",
  "hid=()",
  "midi=()",
  "display-capture=()",
].join(", ");

export default function nextConfig(phase: string): NextConfig {
  // Only `next build` stamps a build. `next dev` shows a development marker instead, and other
  // commands, such as running the standalone server, use the values already inlined by the build.
  const isBuild = phase === PHASE_PRODUCTION_BUILD;
  // Throws, and so fails the build, if CHANGELOG.md is malformed.
  const changelog = readChangelog();
  const version = resolveVersion({ changelog, packageVersion: packageJson.version });
  const buildInfo = resolveBuildInfo({ version, development: !isBuild });
  if (isBuild) {
    // Build workers load this file again; reuse the first time so every bundle gets the same stamp.
    process.env.BUILD_TIME = buildInfo.time;
  }

  return {
    cacheComponents: true,
    partialPrefetching: true,
    output: "standalone",
    htmlLimitedBots,

    // Next.js replaces process.env.KB_* in the app code with these values at build time.
    // Only lib/build-info.ts, which is server-only, reads them, so they stay out of the
    // browser bundles. Admin pages pass what the version dialog needs as props.
    env: {
      KB_VERSION: buildInfo.version,
      KB_BUILD_NUMBER: buildInfo.number,
      KB_BUILD_TIME: buildInfo.time,
      KB_BUILD_COMMIT: buildInfo.commit,
      KB_CHANGELOG: JSON.stringify(changelog),
    },

    async headers() {
      return [
        {
          // Every response. frame-ancestors and X-Frame-Options stop other sites, including
          // same-site subdomains, from framing the app. The policy also blocks plugins and <base>
          // tags, and keeps form posts on this site: the only plain form posts to the same-origin
          // sign-out route, which redirects to /admin, and server actions post to the page itself.
          // Sign-in is a link, not a form. No script-src yet: the static shell is built without a
          // nonce, so the policy would need hashes or dynamic rendering. Articles' JSON-LD
          // (components/JsonLd.tsx) is a data block browsers never run, so a script-src won't affect it.
          source: "/:path*",
          headers: [
            { key: "Content-Security-Policy", value: sitePolicy },
            { key: "X-Frame-Options", value: "DENY" },
            // Browsers use the declared Content-Type instead of guessing one.
            { key: "X-Content-Type-Options", value: "nosniff" },
            // Other sites see only the origin, never article paths or search terms.
            { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
            { key: "Permissions-Policy", value: permissionsPolicy },
          ],
        },
        {
          // Keep the stricter policy that the sign-in routes send: the callback URL holds the
          // authorization code.
          source: "/api/admin/auth/:path*",
          headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
        },
        {
          // Keep the sandbox policy that the article image route sends.
          source: "/api/article-images/:id",
          headers: [{ key: "Content-Security-Policy", value: imagePolicy }],
        },
      ];
    },
  };
}
