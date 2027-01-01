import { act } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import Navbar from "@/components/Navbar";
import { SearchProvider } from "@/components/SearchDialog";

// What usePathname() returns: on the server, the path the page was rendered for; in the browser,
// the address in the location bar.
const current = vi.hoisted(() => ({ pathname: "/" }));

vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => current.pathname,
}));
vi.mock("@/app/search/actions", () => ({ submitSearch: vi.fn() }));

const header = () => <SearchProvider><Navbar /></SearchProvider>;

/** Renders the header on the "server" at one path and hydrates it in the "browser" at another. */
async function hydrate(serverPath: string, browserPath: string) {
  current.pathname = serverPath;
  const container = document.createElement("div");
  container.innerHTML = renderToString(header());
  document.body.append(container);
  current.pathname = browserPath;
  const problems: unknown[] = [];
  const consoleError = vi.spyOn(console, "error").mockImplementation((...args) => { problems.push(args); });
  try {
    await act(async () => {
      hydrateRoot(container, header(), { onRecoverableError: (error) => { problems.push(error); } });
    });
  } finally {
    consoleError.mockRestore();
  }
  const topics = container.querySelector<HTMLAnchorElement>('nav[aria-label="Main navigation"] a[href="/topics"]');
  return { problems, topics, container };
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("the header on a page the proxy rewrote", () => {
  // proxy.ts rewrites a missing article to /_kb-not-found: the server renders that path, while the
  // browser's address is still the article's.
  it("hydrates without a mismatch, then marks the section the address is in", async () => {
    const { problems, topics } = await hydrate("/_kb-not-found", "/articles/does-not-exist");
    expect(problems).toEqual([]);
    expect(topics?.getAttribute("aria-current")).toBe("true");
  });

  it("marks the current section once hydrated on an ordinary page too", async () => {
    const { problems, container } = await hydrate("/articles", "/articles");
    expect(problems).toEqual([]);
    expect(container.querySelector('nav[aria-label="Main navigation"] a[href="/articles"]')?.getAttribute("aria-current")).toBe("page");
  });
});
