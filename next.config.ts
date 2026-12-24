import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import packageJson from "./package.json";
import { resolveBuildInfo } from "./lib/resolve-build-info";

// Headers set here take precedence over the same headers set by route handlers.
const imagePolicy = "default-src 'none'; sandbox; frame-ancestors 'none'";

export default function nextConfig(phase: string): NextConfig {
  // Only `next build` stamps a build. `next dev` shows a development marker instead, and other
  // commands, such as running the standalone server, use the values already inlined by the build.
  const isBuild = phase === PHASE_PRODUCTION_BUILD;
  const buildInfo = resolveBuildInfo({ version: packageJson.version, development: !isBuild });
  if (isBuild) {
    // Build workers load this file again; reuse the first time so every bundle gets the same stamp.
    process.env.BUILD_TIME = buildInfo.time;
  }

  return {
    cacheComponents: true,
    partialPrefetching: true,
    output: "standalone",

    // Next.js replaces process.env.KB_* in the app code with these values at build time.
    // lib/build-info.ts reads them.
    env: {
      KB_VERSION: buildInfo.version,
      KB_BUILD_TIME: buildInfo.time,
      KB_BUILD_COMMIT: buildInfo.commit,
    },

    async headers() {
      return [
        {
          // Stop other sites, including same-site subdomains, from framing the app.
          source: "/:path*",
          headers: [
            { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
            { key: "X-Frame-Options", value: "DENY" },
          ],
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
