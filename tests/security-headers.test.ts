import { PHASE_PRODUCTION_SERVER } from "next/constants";
import { describe, expect, it } from "vitest";
import nextConfig from "@/next.config";

type HeaderRule = { source: string; headers: { key: string; value: string }[] };

// Next.js applies every rule whose source matches, and a later rule's value for the same key wins.
function headersFor(rules: HeaderRule[], sources: string[]) {
  const result: Record<string, string> = {};
  for (const rule of rules) {
    if (!sources.includes(rule.source)) continue;
    for (const { key, value } of rule.headers) result[key] = value;
  }
  return result;
}

const rules = (await nextConfig(PHASE_PRODUCTION_SERVER).headers?.()) as HeaderRule[];

describe("security headers", () => {
  it("sends the security headers on every route", () => {
    expect(headersFor(rules, ["/:path*"])).toEqual({
      "Content-Security-Policy": "frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'",
      "X-Frame-Options": "DENY",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Permissions-Policy": expect.stringMatching(/^camera=\(\), microphone=\(\), geolocation=\(\), /),
    });
  });

  it("allows no browser feature in the permissions policy", () => {
    const policy = headersFor(rules, ["/:path*"])["Permissions-Policy"];
    for (const directive of policy.split(", ")) expect(directive).toMatch(/^[a-z-]+=\(\)$/);
    // Chrome no longer recognises it and warns on every page.
    expect(policy).not.toContain("browsing-topics");
  });

  it("keeps no-referrer on the sign-in routes", () => {
    expect(headersFor(rules, ["/:path*", "/api/admin/auth/:path*"])["Referrer-Policy"]).toBe("no-referrer");
  });

  it("keeps the sandbox policy on article images", () => {
    const image = headersFor(rules, ["/:path*", "/api/article-images/:id"]);
    expect(image["Content-Security-Policy"]).toBe("default-src 'none'; sandbox; frame-ancestors 'none'");
    expect(image["X-Content-Type-Options"]).toBe("nosniff");
  });

  it("lists the catch-all rule first, so the narrower rules override it", () => {
    expect(rules.map((rule) => rule.source)).toEqual(["/:path*", "/api/admin/auth/:path*", "/api/article-images/:id"]);
  });
});
