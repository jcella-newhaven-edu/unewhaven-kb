import type { ReactElement } from "react";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SearchPage from "@/app/search/page";
import { searchArticles, type SearchResult } from "@/lib/data/search";

vi.mock("@/lib/data/search", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/data/search")>(),
  searchArticles: vi.fn(),
}));
vi.mock("@/app/search/actions", () => ({ submitSearch: vi.fn() }));
// The suggestions load from the database at request time; tests/not-found-suggestions.test.tsx covers them.
vi.mock("@/app/not-found-suggestions", () => ({ default: () => null }));

const results = [
  { slug: "connect-to-the-vpn", title: "Connect to the VPN", summary: "From off campus.", topicSlug: "network", topicTitle: "Wi-Fi & Network" },
  { slug: "vpn-errors", title: "VPN error messages", summary: "", topicSlug: "network", topicTitle: "Wi-Fi & Network" },
] as SearchResult[];

beforeEach(() => {
  vi.mocked(searchArticles).mockReset().mockResolvedValue(results);
});

type Child = ReactElement<object, (props: object) => Promise<ReactElement>>;

/**
 * Renders app/search/page.tsx for a ?q= value: the query box and the results are async server
 * components inside Suspense boundaries, so each is awaited here and its result rendered.
 */
async function renderSearchPage(q: string | string[] | undefined) {
  const page = SearchPage({ params: Promise.resolve({}), searchParams: Promise.resolve(q === undefined ? {} : { q }) }) as ReactElement<{ children: ReactElement[] }>;
  const boundaries = page.props.children.filter((child): child is ReactElement<{ children: Child }> =>
    typeof child === "object" && child !== null && typeof (child.props as { children?: Child }).children?.type === "function");
  const [box, content] = await Promise.all(boundaries.map(({ props: { children } }) => children.type(children.props)));
  return render(<main><h1>Search</h1>{box}{content}</main>);
}

const searchBox = () => screen.getByRole("searchbox", { name: "Search articles" }) as HTMLInputElement;

describe("the search page", () => {
  it("lists each result title as an h3 under the result count's h2", async () => {
    await renderSearchPage("vpn");
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("2 articles match “vpn”");
    expect(screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual([
      "Connect to the VPN",
      "VPN error messages",
    ]);
  });

  it("quotes, searches and fills the box with the query as it is searched", async () => {
    const long = `${"wifi   ".repeat(20)}printer ${"a".repeat(200)}`;
    const searched = `${"wifi ".repeat(20)}printer ${"a".repeat(200)}`.slice(0, 100).trimEnd();
    await renderSearchPage(long);
    expect(searchArticles).toHaveBeenCalledWith(searched, expect.any(Number));
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(`2 articles match “${searched}”`);
    expect(searchBox().value).toBe(searched);
  });

  it("treats a query that normalizes to nothing as no query", async () => {
    await renderSearchPage("\0 \0");
    expect(searchArticles).not.toHaveBeenCalled();
    expect(screen.getByText("Type a word or two above to search every article.")).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
    expect(searchBox().value).toBe("");
  });

  it("uses the first ?q= when the link repeats it", async () => {
    await renderSearchPage(["  vpn  ", "printer"]);
    expect(searchArticles).toHaveBeenCalledWith("vpn", expect.any(Number));
    expect(searchBox().value).toBe("vpn");
  });
});
