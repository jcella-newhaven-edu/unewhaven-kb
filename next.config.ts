import type { NextConfig } from "next";

// Headers set here take precedence over the same headers set by route handlers.
const imagePolicy = "default-src 'none'; sandbox; frame-ancestors 'none'";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  output: "standalone",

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

export default nextConfig;
