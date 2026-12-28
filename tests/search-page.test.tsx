import type { ReactElement } from "react";
import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SearchPage from "@/app/search/page";
import { searchGuides, type SearchResult } from "@/lib/data/search";
import { axeViolations } from "./axe";

vi.mock("@/lib/data/search", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/data/search")>(),
  searchGuides: vi.fn(),
}));
vi.mock("@/app/search/actions", () => ({ submitSearch: vi.fn() }));
// The suggestions load from the database at request time; tests/not-found-suggestions.test.tsx covers them.
vi.mock("@/app/not-found-suggestions", () => ({ default: () => null }));

const results = [
  { slug: "connect-to-the-vpn", title: "Connect to the VPN", summary: "From off campus.", topicSlug: "network", topicTitle: "Wi-Fi & Network" },
  { slug: "vpn-errors", title: "VPN error messages", summary: "", topicSlug: "network", topicTitle: "Wi-Fi & Network" },
] as SearchResult[];

/** What the mocked search returns: these results, with no audience picked from the words unless given. */
function found(
  list: SearchResult[],
  inferredAudience: "students" | "faculty_staff" | null = null,
  { taggedLeftOut = false, otherLeftOut = false } = {},
) {
  vi.mocked(searchGuides).mockResolvedValue({ results: list, inferredAudience, taggedLeftOut, otherLeftOut });
}

beforeEach(() => {
  vi.mocked(searchGuides).mockReset();
  found(results);
});

type Child = ReactElement<object, (props: object) => Promise<ReactElement>>;

/**
 * Renders app/search/page.tsx for a ?q= value: the query box and the results are async server
 * components inside Suspense boundaries, so each is awaited here and its result rendered.
 */
async function renderSearchPage(q: string | string[] | undefined, more: Record<string, string | string[]> = {}) {
  const searchParams = { ...(q === undefined ? {} : { q }), ...more };
  const page = SearchPage({ params: Promise.resolve({}), searchParams: Promise.resolve(searchParams) }) as ReactElement<{ children: ReactElement[] }>;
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
    expect(searchGuides).toHaveBeenCalledWith(searched, expect.any(Number), null);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(`2 articles match “${searched}”`);
    expect(searchBox().value).toBe(searched);
  });

  it("treats a query that normalizes to nothing as no query", async () => {
    await renderSearchPage("\0 \0");
    expect(searchGuides).not.toHaveBeenCalled();
    expect(screen.getByText("Type a word or two above to search every article.")).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
    expect(searchBox().value).toBe("");
  });

  it("uses the first ?q= when the link repeats it", async () => {
    await renderSearchPage(["  vpn  ", "printer"]);
    expect(searchGuides).toHaveBeenCalledWith("vpn", expect.any(Number), null);
    expect(searchBox().value).toBe("vpn");
  });
});

describe("the search page's Audience filter", () => {
  const audienceSelect = () => screen.getByRole("combobox", { name: "Audience" }) as HTMLSelectElement;

  it("offers All, Students, and Faculty and staff in the search form, All by default", async () => {
    await renderSearchPage("vpn");
    const select = audienceSelect();
    expect(select.name).toBe("audience");
    expect(select.form).toBe(searchBox().form);
    expect([...select.options].map((option) => [option.value, option.text])).toEqual([
      ["all", "All"], ["students", "Students"], ["faculty-staff", "Faculty and staff"],
    ]);
    expect(select.value).toBe("all");
    expect(screen.queryByRole("link", { name: "Show all audiences" })).toBeNull();
  });

  it("narrows the search from ?audience= and says so in the result count", async () => {
    const { container } = await renderSearchPage("vpn", { audience: "students" });
    expect(searchGuides).toHaveBeenCalledWith("vpn", expect.any(Number), "students");
    expect(audienceSelect().value).toBe("students");
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("2 articles for students match “vpn”");
    expect(screen.getByText(/Guides for everyone are included/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Show all audiences" }).getAttribute("href")).toBe("/search?q=vpn");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows each result's audience label by its title", async () => {
    found([
      { ...results[0], audience: "faculty_staff" },
      { ...results[1], audience: "everyone" },
    ]);
    await renderSearchPage("vpn", { audience: "faculty-staff" });
    expect(screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent?.replace(/\s+/g, " ")))
      .toEqual(["Connect to the VPN, For faculty and staff", "VPN error messages"]);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("2 articles for faculty and staff match “vpn”");
  });

  it("offers the same search for every audience when the narrowed one finds nothing", async () => {
    found([]);
    await renderSearchPage("grades", { audience: "faculty-staff" });
    expect(document.getElementById("search-results-heading")?.textContent).toBe("No articles for faculty and staff match “grades”");
    expect(screen.getByRole("link", { name: "Search all audiences" }).getAttribute("href")).toBe("/search?q=grades");
  });

  it("treats an unknown audience as none chosen", async () => {
    await renderSearchPage("vpn", { audience: "staff" });
    expect(searchGuides).toHaveBeenCalledWith("vpn", expect.any(Number), null);
    expect(audienceSelect().value).toBe("all");
    expect(within(screen.getByRole("heading", { level: 2 })).queryByText(/for /)).toBeNull();
  });
});

describe("the search page's audience from the search's words", () => {
  const studentResults = [
    { ...results[0], slug: "borrow-a-laptop", title: "Borrow a laptop", audience: "students" },
    { ...results[1], slug: "campus-wifi", title: "Campus Wi-Fi", audience: "everyone" },
  ] as SearchResult[];

  it("says why guides for students come first, politely, with a link that searches every audience", async () => {
    found(studentResults, "students");
    const { container } = await renderSearchPage("student");
    expect(searchGuides).toHaveBeenCalledWith("student", expect.any(Number), null);
    const heading = screen.getByRole("heading", { level: 2 });
    expect(heading.textContent).toBe("2 articles match “student”");
    const notice = screen.getByRole("status");
    expect(notice.textContent?.replace(/\s+/g, " ")).toBe(
      "Showing guides for students first, then guides for everyone, because your search mentions students. Search all audiences",
    );
    // Read after the count when the count takes focus after a search.
    expect(heading.getAttribute("aria-describedby")).toBe(notice.id);
    expect(within(notice).getByRole("link", { name: "Search all audiences" }).getAttribute("href")).toBe("/search?q=student&audience=all");
    // The filter wasn't chosen, so the select still shows All and the count isn't "for students".
    expect((screen.getByRole("combobox", { name: "Audience" }) as HTMLSelectElement).value).toBe("all");
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent?.replace(/\s+/g, " ")))
      .toEqual(["Borrow a laptop, For students", "Campus Wi-Fi"]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("names faculty and staff for a search that mentions them", async () => {
    found([{ ...results[0], audience: "faculty_staff" }, { ...results[1], audience: "everyone" }], "faculty_staff");
    await renderSearchPage("staff email");
    expect(screen.getByRole("status").textContent).toMatch(
      /^Showing guides for faculty and staff first, then guides for everyone, because your search mentions faculty and staff\./,
    );
    expect(screen.getByRole("link", { name: "Search all audiences" }).getAttribute("href")).toBe("/search?q=staff+email&audience=all");
  });

  it("searches every audience, picking none, for ?audience=all", async () => {
    await renderSearchPage("student", { audience: "all" });
    expect(searchGuides).toHaveBeenCalledWith("student", expect.any(Number), "all");
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("heading", { level: 2 }).getAttribute("aria-describedby")).toBeNull();
    expect((screen.getByRole("combobox", { name: "Audience" }) as HTMLSelectElement).value).toBe("all");
    expect(screen.queryByRole("link", { name: /all audiences/ })).toBeNull();
  });

  it("links a filtered search for every audience with ?audience=all only when the words would pick one", async () => {
    await renderSearchPage("student vpn", { audience: "faculty-staff" });
    expect(searchGuides).toHaveBeenCalledWith("student vpn", expect.any(Number), "faculty-staff");
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("link", { name: "Show all audiences" }).getAttribute("href")).toBe("/search?q=student+vpn&audience=all");
  });

  it("says which guides were left out when the search finds nothing, and offers every audience", async () => {
    found([], "students", { otherLeftOut: true });
    await renderSearchPage("student zebra");
    expect(document.getElementById("search-results-heading")?.textContent).toBe("No articles match “student zebra”");
    expect(screen.getByRole("status").textContent).toBe(
      "Guides only for faculty and staff were left out, because your search mentions students.",
    );
    expect(screen.getAllByRole("link", { name: "Search all audiences" }).map((link) => link.getAttribute("href")))
      .toEqual(["/search?q=student+zebra&audience=all"]);
  });

  it("says only what was listed: no 'first' without guides for the audience, and no 'then' without guides for everyone", async () => {
    found([{ ...results[1], audience: "everyone" }], "students");
    await renderSearchPage("student zebra");
    expect(screen.getByRole("status").textContent?.replace(/\s+/g, " ")).toBe(
      "No guides for students match, so these are guides for everyone. Guides only for faculty and staff are not shown, "
      + "because your search mentions students. Search all audiences",
    );

    found([{ ...results[0], audience: "students" }], "students");
    await renderSearchPage("student vpn");
    expect(screen.getAllByRole("status").at(-1)?.textContent).toMatch(/^Showing guides for students, because your search mentions students\./);
  });

  it("says some matching guides were left out when guides for the audience match only its word", async () => {
    // "faculty zzz": no faculty guide says "zzz", so those that say "faculty" aren't listed.
    found([{ ...results[1], audience: "everyone" }], "faculty_staff", { taggedLeftOut: true });
    await renderSearchPage("faculty zzz");
    expect(screen.getByRole("status").textContent).toMatch(
      /^Showing guides for everyone\. Some matching guides were left out, because your search mentions faculty and staff\./,
    );

    found([], "faculty_staff", { taggedLeftOut: true, otherLeftOut: true });
    await renderSearchPage("faculty zzzz");
    expect(screen.getAllByRole("status").at(-1)?.textContent).toBe(
      "Some matching guides were left out, because your search mentions faculty and staff.",
    );
  });

  it("says nothing about the audience when nothing was listed or left out", async () => {
    found([], "students");
    await renderSearchPage("student zebra");
    expect(screen.queryByRole("status")).toBeNull();
    expect(document.getElementById("search-results-heading")?.getAttribute("aria-describedby")).toBeNull();
    // Every audience would find nothing too, so it isn't offered.
    expect(screen.queryByRole("link", { name: "Search all audiences" })).toBeNull();
  });
});
