import { renderToStaticMarkup } from "react-dom/server";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import AccessibilityPage from "@/app/accessibility/page";
import RootLayout from "@/app/layout";
import NoScriptNotice, { NO_SCRIPT_MESSAGE } from "@/components/NoScriptNotice";

// Next.js compiles next/font calls at build time; outside it the loader isn't a function.
vi.mock("next/font/local", () => ({ default: () => ({ variable: "font-geist" }) }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/app/search/actions", () => ({ submitSearch: vi.fn() }));
// The alerts need the database; the layout shows nothing for them while they load.
vi.mock("@/components/SiteAlerts", () => ({ default: () => null }));

/** The text inside the page's <noscript> elements, which only a browser without scripts shows. */
function noscriptText(html: string) {
  return [...html.matchAll(/<noscript>([\s\S]*?)<\/noscript>/g)].map(([, inner]) => inner.replace(/<[^>]+>/g, ""));
}

describe("without JavaScript", () => {
  it("every page says below the header that the knowledge base needs JavaScript", () => {
    const html = renderToStaticMarkup(<RootLayout params={Promise.resolve({})}><main>Loading guide…</main></RootLayout>);
    expect(noscriptText(html)).toEqual([`JavaScript is turned off: ${NO_SCRIPT_MESSAGE}`]);
    // After the header, before the page's content.
    expect(html.indexOf("<noscript>")).toBeGreaterThan(html.indexOf("</header>"));
    expect(html.indexOf("<noscript>")).toBeLessThan(html.indexOf('id="kb-content"'));
    expect(NO_SCRIPT_MESSAGE).toMatch(/needs JavaScript.*Turn JavaScript on.*reload the page\.$/);
  });

  it("the notice is a warning, in the alert banner's colours, and isn't printed", () => {
    const html = renderToStaticMarkup(<NoScriptNotice />);
    expect(html).toContain("border-kb-warning-edge bg-kb-warning-bg");
    expect(html).toContain("print:hidden");
    expect(html).toContain('aria-hidden="true"');
  });

  it("the accessibility statement lists it among its known limitations", () => {
    render(<AccessibilityPage />);
    const limitations = screen.getByRole("region", { name: "Known limitations" });
    expect(within(limitations).getAllByRole("listitem")[0].textContent).toMatch(
      /^The knowledge base needs JavaScript\. With it turned off, guides, topics and search results don’t appear,\s+and each page says so instead\.$/,
    );
  });
});
