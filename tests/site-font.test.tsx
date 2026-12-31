import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import GlobalError from "@/app/global-error";

// next/font only works in a Next.js build; the class name stands in for the one it generates.
vi.mock("@/app/site-font", () => ({ siteFont: { variable: "site-font-variable", className: "site-font", style: { fontFamily: "Geist" } } }));

const source = (file: string) => readFileSync(join(process.cwd(), file), "utf8");

describe("the site's preview font", () => {
  it("is set on the site-wide error page's <html>, which replaces the root layout's", () => {
    const html = renderToStaticMarkup(<GlobalError error={new Error("Root layout failed")} retry={() => {}} />);
    const htmlClass = html.match(/<html[^>]*class="([^"]*)"/)?.[1].split(" ");
    expect(htmlClass).toContain("site-font-variable");
    expect(htmlClass).toContain("antialiased");
  });

  it("comes from one shared definition, used by the root layout too", () => {
    const layout = source("app/layout.tsx");
    expect(layout).toContain('import { siteFont } from "./site-font";');
    expect(layout).toContain("${siteFont.variable}");
    expect(layout).not.toContain("localFont(");
    expect(source("app/global-error.tsx")).not.toContain("localFont(");
    expect(source("app/site-font.ts")).toContain('variable: "--font-kb-geist"');
  });

  it("can't make the font stack invalid when its variable is missing", () => {
    const stack = source("app/globals.css").match(/--font-sans:\s*([^;]+);/)?.[1];
    // Avenir first, the preview font next, then the system fonts, as before; the var() has a fallback.
    expect(stack).toBe('"Avenir Next", Avenir, var(--font-kb-geist, ui-sans-serif), ui-sans-serif, system-ui, sans-serif');
  });
});
