import type { ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SearchPage, { metadata } from "@/app/search/page";
import { RefineColumn, type RefineProps } from "@/app/search/refine-results";
import { getTopicMemberships, searchGuides, type SearchResult } from "@/lib/data/search";
import { getAllTopics, type Topic } from "@/lib/data/topics";
import { axeViolations } from "./axe";

const router = vi.hoisted(() => ({
  push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn(),
}));

vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => router,
}));
vi.mock("@/lib/data/search", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/data/search")>(),
  searchGuides: vi.fn(),
  getTopicMemberships: vi.fn(),
}));
vi.mock("@/lib/data/topics", () => ({ getAllTopics: vi.fn() }));
vi.mock("@/app/search/actions", () => ({ submitSearch: vi.fn() }));
// The suggestions load from the database at request time; tests/not-found-suggestions.test.tsx covers them.
vi.mock("@/app/not-found-suggestions", () => ({ default: () => null }));

const topics: Topic[] = [
  { slug: "network", title: "Wi-Fi and network", icon: "wifi", description: "", order: 1, parentSlug: null },
  { slug: "vpn", title: "VPN", icon: "lock-closed", description: "", order: 1, parentSlug: "network" },
  { slug: "accounts", title: "Accounts and passwords", icon: "key", description: "", order: 2, parentSlug: null },
  { slug: "email", title: "Email and calendar", icon: "envelope", description: "", order: 3, parentSlug: null },
];

const results = [
  { slug: "connect-to-the-vpn", title: "Connect to the VPN", summary: "Use the VPN from off campus.", topicSlug: "vpn", topicTitle: "VPN", topicIcon: "lock-closed", audience: "everyone" },
  { slug: "vpn-errors", title: "VPN error messages", summary: "", topicSlug: "network", topicTitle: "Wi-Fi and network", topicIcon: "wifi", audience: "everyone" },
] as SearchResult[];

/** What the mocked search returns: these results, with no audience picked from the words unless given. */
function found(
  list: SearchResult[],
  inferredAudience: "students" | "faculty_staff" | null = null,
  { taggedLeftOut = false, otherLeftOut = false } = {},
) {
  vi.mocked(searchGuides).mockResolvedValue({ results: list, inferredAudience, taggedLeftOut, otherLeftOut });
}

/** Memberships: each guide under its primary topic, and "connect-to-the-vpn" under Accounts too. */
function memberships(slugs: readonly string[]) {
  const all = [
    { articleSlug: "connect-to-the-vpn", topicSlug: "vpn" },
    { articleSlug: "connect-to-the-vpn", topicSlug: "accounts" },
    { articleSlug: "vpn-errors", topicSlug: "network" },
    { articleSlug: "borrow-a-laptop", topicSlug: "accounts" },
    { articleSlug: "campus-wifi", topicSlug: "network" },
  ];
  return Promise.resolve(all.filter((m) => slugs.includes(m.articleSlug)));
}

beforeEach(() => {
  vi.mocked(searchGuides).mockReset();
  vi.mocked(getTopicMemberships).mockReset().mockImplementation(memberships);
  vi.mocked(getAllTopics).mockReset().mockResolvedValue(topics);
  router.push.mockReset();
  found(results);
});

type Child = ReactElement<object, (props: object) => Promise<ReactElement>>;

/**
 * Renders app/search/page.tsx for a ?q= value: the query box and the results are async server
 * components inside Suspense boundaries, so each is awaited here and its result rendered.
 */
async function renderSearchPage(q: string | string[] | undefined, more: Record<string, string | string[]> = {}) {
  const [box, content] = await searchPageParts(q, more);
  return render(<main><h1>Search</h1>{box}{content}</main>);
}

/** The query box and the results, awaited, as the server renders them inside their Suspense boundaries. */
async function searchPageParts(q: string | string[] | undefined, more: Record<string, string | string[]> = {}) {
  const searchParams = { ...(q === undefined ? {} : { q }), ...more };
  const page = SearchPage({ params: Promise.resolve({}), searchParams: Promise.resolve(searchParams) }) as ReactElement<{ children: ReactElement[] }>;
  const boundaries = page.props.children.filter((child): child is ReactElement<{ children: Child }> =>
    typeof child === "object" && child !== null && typeof (child.props as { children?: Child }).children?.type === "function");
  return Promise.all(boundaries.map(({ props: { children } }) => children.type(children.props)));
}

/** The Audience choices' links in the server's HTML, before the page hydrates: [href, aria-current]. */
async function serverAudienceLinks(q: string, more: Record<string, string> = {}) {
  const [, content] = await searchPageParts(q, more);
  const doc = new DOMParser().parseFromString(renderToString(<main>{content}</main>), "text/html");
  const nav = doc.querySelector("nav[aria-labelledby='refine-audience-heading']")!;
  return [...nav.querySelectorAll("a")].map((link) => [link.getAttribute("href"), link.getAttribute("aria-current")]);
}

const searchBox = () => screen.getByRole("searchbox", { name: "Search guides" }) as HTMLInputElement;
const count = () => document.getElementById("search-results-heading")!;
const spoken = (element: Element) => element.textContent?.replace(/\s+/g, " ").trim();
/** What a screen reader names it. */
function named(element: Element): string {
  const label = element.getAttribute("aria-label");
  if (label) return label;
  const labelledBy = element.getAttribute("aria-labelledby");
  if (labelledBy) return labelledBy.split(" ").map((id) => named(document.getElementById(id)!)).join(" ");
  const shown = element.cloneNode(true) as Element;
  for (const hidden of shown.querySelectorAll("[aria-hidden='true']")) hidden.remove();
  return shown.textContent!.replace(/\s+/g, " ").replace(/ ,/g, ",").replace(/ \./g, ".").trim();
}
/** The wide-screen "Refine results" column. The phone's Filters disclosure holds the same choices, closed. */
const refine = () => screen.getByRole("region", { name: "Refine results" });
const audienceGrid = () => within(refine()).getByRole("grid", { name: "Audience" });
const topicNav = () => within(refine()).getByRole("navigation", { name: "Topic" });
const LIMIT = 51;

describe("the search page", () => {
  it("keeps search engines from indexing it, since its heading quotes any ?q=, but lets them follow its links", () => {
    expect(metadata).toEqual({ title: "Search", robots: { index: false, follow: true } });
  });

  it("lists each result title as an h3 under the result count's h2", async () => {
    await renderSearchPage("vpn");
    expect(count().tagName).toBe("H2");
    expect(count().textContent).toBe("2 guides match “vpn”");
    expect(screen.getAllByRole("heading", { level: 3 }).map(spoken).slice(-2)).toEqual([
      "Connect to the VPN",
      "VPN error messages",
    ]);
  });

  it("quotes, searches and fills the box with the query as it is searched", async () => {
    const long = `${"wifi   ".repeat(20)}printer ${"a".repeat(200)}`;
    const searched = `${"wifi ".repeat(20)}printer ${"a".repeat(200)}`.slice(0, 100).trimEnd();
    await renderSearchPage(long);
    expect(searchGuides).toHaveBeenCalledWith(searched, LIMIT, null, null);
    expect(count().textContent).toBe(`2 guides match “${searched}”`);
    expect(searchBox().value).toBe(searched);
  });

  it("treats a query that normalizes to nothing as no query", async () => {
    await renderSearchPage("\0 \0");
    expect(searchGuides).not.toHaveBeenCalled();
    expect(screen.getByText("Type a word or two above to search every guide.")).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
    expect(searchBox().value).toBe("");
  });

  it("uses the first ?q= when the link repeats it", async () => {
    await renderSearchPage(["  vpn  ", "printer"]);
    expect(searchGuides).toHaveBeenCalledWith("vpn", LIMIT, null, null);
    expect(searchBox().value).toBe("vpn");
  });

  it("uses HeroUI's SearchField in the form, which sends the search as q", async () => {
    await renderSearchPage("vpn");
    const box = searchBox();
    expect(box.name).toBe("q");
    expect(box.maxLength).toBe(100);
    expect(box.closest("form")?.getAttribute("role")).toBe("search");
    expect(box.closest("[data-slot='search-field'], .search-field")).toBeTruthy();
  });

  it("makes the search box's clear button a 44px target on phones and touch screens", async () => {
    await renderSearchPage("vpn");
    const clear = screen.getByRole("button", { name: "Clear search", hidden: true });
    for (const c of ["touch:size-11", "touch:-my-3", "touch:rounded-full"]) expect(clear.className).toContain(c);
  });

  it("lets the search box shrink, so the icon and clear button fit in the field on a 320 pixel phone", async () => {
    await renderSearchPage("vpn");
    // A flex item's least width is otherwise the input's own, 20 characters wide.
    expect(searchBox().className.split(" ")).toContain("min-w-0");
  });

  it("lays the results out in the Topics page's layout: a Refine column from the tablet width, no box, thin lines, readable lines", async () => {
    const { container } = await renderSearchPage("vpn");
    // BrowseSidebarLayout, shared with the Topics page: the column, sticky (kb-rail), then the results.
    const rail = refine().parentElement!;
    expect(rail.className).toEqual(expect.stringContaining("kb-rail"));
    expect(rail.className).toContain("max-tablet:hidden");
    expect(rail.parentElement!.className).toContain("tablet:grid-cols-[13rem_minmax(0,1fr)]");
    expect(rail.parentElement!.className).toContain("wide:grid-cols-[15.5rem_minmax(0,1fr)]");
    const list = container.querySelector("ul.divide-y")!;
    expect(list.className).not.toMatch(/\brounded|\bborder\b/);
    expect(list.className).toContain("divide-kb-line");
    expect(within(list as HTMLElement).getByText("Use the", { exact: false }).className).toContain("max-w-[75ch]");
    // No one-off width cap on the page any more: the container's full width.
    expect(container.innerHTML).not.toContain("max-w-3xl rounded-2xl");
  });

  it("shows each result's topic with its icon, the title as a link with its audience label, and the matching words marked", async () => {
    found([{ ...results[0], audience: "students" }, results[1]]);
    const { container } = await renderSearchPage("vpn campus");
    const first = screen.getByRole("link", { name: "Connect to the VPN, For students" });
    expect(first.getAttribute("href")).toBe("/articles/connect-to-the-vpn");
    expect(first.closest("h3")).toBeTruthy();
    const item = first.closest("li")!;
    // The topic is read after the title, and shown above it.
    const topic = within(item).getByText("VPN", { selector: "span" }).parentElement!;
    expect(topic.className).toContain("order-first");
    expect(topic.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    expect(item.lastElementChild?.previousElementSibling).toBe(topic);
    expect([...item.querySelectorAll("mark")].map((mark) => mark.textContent)).toEqual(["VPN", "campus"]);
    // The label is HeroUI's Chip.
    expect(first.querySelector("[data-slot='chip']")?.textContent?.trim()).toBe("For students");
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("the search page's Audience choices", () => {
  it("offers All, Students, and Faculty and staff as a single-selection HeroUI TagGroup with counts", async () => {
    found([...results, { ...results[0], slug: "grades", title: "Post grades", audience: "faculty_staff" }]);
    const { container } = await renderSearchPage("vpn");
    const grid = audienceGrid();
    expect(grid.getAttribute("aria-multiselectable")).toBeNull();
    const rows = within(grid).getAllByRole("row");
    expect(rows.map(named)).toEqual(["All, 3 guides", "Students, 2 guides", "Faculty and staff, 3 guides"]);
    expect(rows.map((row) => row.getAttribute("aria-selected"))).toEqual(["true", "false", "false"]);
    // The names screen readers hear, as Testing Library computes them.
    expect(within(grid).getByRole("row", { name: "Students, 2 guides" })).toBe(rows[1]);
    expect(within(topicNav()).getByRole("link", { name: "Wi-Fi and network, 2 guides" }).getAttribute("href")).toBe("/search?q=vpn&topic=network");
    // Chosen by its shaded background and bold text only.
    expect(rows[0].className).toContain("data-[selected=true]:bg-kb-highlight");
    expect(rows[0].className).toContain("data-[selected=true]:font-bold");
    expect(rows[0].className).not.toMatch(/border-[se]-|shadow-\[inset/);
    expect(screen.queryByRole("link", { name: "Show all audiences" })).toBeNull();
    // The search form no longer holds a select.
    expect(screen.queryByRole("combobox", { name: "Audience" })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("goes to the choice's address, as a new search whose count takes focus", async () => {
    await renderSearchPage("vpn", { topic: "network" });
    const user = userEvent.setup();
    await user.click(within(audienceGrid()).getByRole("row", { name: /^Faculty and staff/ }));
    expect(router.push).toHaveBeenCalledExactlyOnceWith("/search?q=vpn&audience=faculty-staff&topic=network");
    // Choosing the chosen one again does nothing.
    router.push.mockClear();
    await user.click(within(audienceGrid()).getByRole("row", { name: /^All/ }));
    expect(router.push).not.toHaveBeenCalled();
  });

  it("moves through the choices with the arrow keys and chooses with Enter", async () => {
    await renderSearchPage("vpn");
    const user = userEvent.setup();
    await user.tab();
    while (!audienceGrid().contains(document.activeElement)) await user.tab();
    expect(named(document.activeElement!)).toBe("All, 2 guides");
    await user.keyboard("{ArrowDown}");
    expect(named(document.activeElement!)).toBe("Students, 2 guides");
    expect(router.push).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    expect(router.push).toHaveBeenCalledExactlyOnceWith("/search?q=vpn&audience=students");
  });

  it("renders the choices as links on the server, which work without scripts and before the page hydrates", async () => {
    const props: RefineProps = {
      audiences: [
        { value: "all", label: "All", count: 2, href: "/search?q=vpn&topic=network" },
        { value: "students", label: "Students", count: 2, href: "/search?q=vpn&audience=students&topic=network" },
        { value: "faculty-staff", label: "Faculty and staff", count: 2, href: "/search?q=vpn&audience=faculty-staff&topic=network" },
      ],
      selectedAudience: "all",
      topics: [{ slug: null, title: "All topics", icon: null, count: 2, href: "/search?q=vpn" }],
      selectedTopic: null,
      countsCapped: false,
      cappedNote: "",
    };
    const html = renderToString(<RefineColumn {...props} />);
    const doc = new DOMParser().parseFromString(html, "text/html");
    const nav = doc.querySelector("nav[aria-labelledby='refine-audience-heading']")!;
    expect(doc.getElementById("refine-audience-heading")?.textContent).toBe("Audience");
    expect(nav.querySelector("[role='grid']")).toBeNull();
    const links = [...nav.querySelectorAll("a")];
    expect(links.map(named)).toEqual(["All, 2 guides", "Students, 2 guides", "Faculty and staff, 2 guides"]);
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/search?q=vpn&topic=network",
      "/search?q=vpn&audience=students&topic=network",
      "/search?q=vpn&audience=faculty-staff&topic=network",
    ]);
    expect(links.map((link) => link.getAttribute("aria-current"))).toEqual(["page", null, null]);
    // Styled as the TagGroup's rows are: the chosen one shaded and bold.
    expect(links[0].className).toContain("aria-[current=page]:bg-kb-highlight");
    expect(links[0].className).toContain("aria-[current=page]:font-bold");
  });

  it("narrows the search from ?audience= and says so in the result count", async () => {
    const { container } = await renderSearchPage("vpn", { audience: "students" });
    expect(searchGuides).toHaveBeenCalledWith("vpn", LIMIT, "students", null);
    // The Audience counts come from the same search for every audience.
    expect(searchGuides).toHaveBeenCalledWith("vpn", LIMIT, "all", null);
    expect(within(audienceGrid()).getByRole("row", { selected: true }).textContent).toMatch(/^Students/);
    expect(count().textContent).toBe("2 guides for students match “vpn”");
    expect(screen.getByText(/Guides for everyone are included/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Show all audiences" }).getAttribute("href")).toBe("/search?q=vpn");
    // 44px to tap on phones and on touch screens of any width, such as a tablet.
    for (const link of [screen.getByRole("link", { name: "Show all audiences" })]) {
      expect(link.className.split(" ")).toEqual(expect.arrayContaining(["touch:inline-flex", "touch:min-h-11", "touch:items-center"]));
    }
    // A new search from the form keeps the filter.
    expect((searchBox().form!.elements.namedItem("audience") as HTMLInputElement).value).toBe("students");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("sends no audience with the form when none narrows the search", async () => {
    await renderSearchPage("vpn", { audience: "all" });
    expect(searchBox().form!.elements.namedItem("audience")).toBeNull();
  });

  it("offers the same search for every audience when the narrowed one finds nothing", async () => {
    found([]);
    await renderSearchPage("grades", { audience: "faculty-staff" });
    expect(count().textContent).toBe("No guides for faculty and staff match “grades”");
    expect(screen.getByRole("link", { name: "Search all audiences" }).getAttribute("href")).toBe("/search?q=grades");
    // Nothing to refine.
    expect(screen.queryByRole("region", { name: "Refine results" })).toBeNull();
  });

  it("treats an unknown audience as none chosen", async () => {
    await renderSearchPage("vpn", { audience: "staff" });
    expect(searchGuides).toHaveBeenCalledWith("vpn", LIMIT, null, null);
    expect(within(audienceGrid()).getByRole("row", { selected: true }).textContent).toMatch(/^All/);
    expect(within(count()).queryByText(/for /)).toBeNull();
  });
});

describe("the search page's Topic choices", () => {
  it("lists All topics and each top-level topic in the results, with counts, as links", async () => {
    const { container } = await renderSearchPage("vpn");
    const links = within(topicNav()).getAllByRole("link");
    // The VPN subtopic's guide counts under Wi-Fi and network; a guide under two topics counts in both.
    expect(links.map(named)).toEqual(["All topics, 2 guides", "Wi-Fi and network, 2 guides", "Accounts and passwords, 1 guide"]);
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/search?q=vpn",
      "/search?q=vpn&topic=network",
      "/search?q=vpn&topic=accounts",
    ]);
    expect(links[0].getAttribute("aria-current")).toBe("page");
    expect(links[0].className).toContain("aria-[current=page]:bg-kb-highlight");
    expect(getTopicMemberships).toHaveBeenCalledWith(["connect-to-the-vpn", "vpn-errors"]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("narrows the search to a topic and its subtopics, keeping the Audience filter, and counts topics without it", async () => {
    await renderSearchPage("vpn", { topic: "network", audience: "students" });
    expect(searchGuides).toHaveBeenCalledWith("vpn", LIMIT, "students", ["network", "vpn"]);
    expect(searchGuides).toHaveBeenCalledWith("vpn", LIMIT, "students", null);
    expect(searchGuides).toHaveBeenCalledWith("vpn", LIMIT, "all", ["network", "vpn"]);
    expect(count().textContent).toBe("2 guides for students in Wi-Fi and network match “vpn”");
    const current = within(topicNav()).getByRole("link", { current: "page" });
    expect(spoken(current)).toMatch(/^Wi-Fi and network/);
    expect(within(topicNav()).getByRole("link", { name: /^All topics/ }).getAttribute("href")).toBe("/search?q=vpn&audience=students");
    expect(within(audienceGrid()).getByRole("row", { name: /^All,/ })).toBeTruthy();
  });

  it("takes a subtopic's slug as its topic, and an unknown or empty one as every topic", async () => {
    await renderSearchPage("vpn", { topic: "vpn" });
    expect(searchGuides).toHaveBeenCalledWith("vpn", LIMIT, null, ["network", "vpn"]);

    for (const topic of ["nope", "", ["accounts", "network"]]) {
      vi.mocked(searchGuides).mockClear();
      await renderSearchPage("vpn", { topic });
      const expected = Array.isArray(topic) ? ["accounts"] : null;
      expect(searchGuides).toHaveBeenCalledWith("vpn", LIMIT, null, expected);
    }
  });

  it("composes with the audience the search's words pick: the tag shows it, and its links keep the words' choice", async () => {
    found([{ ...results[0], audience: "students" }], "students");
    await renderSearchPage("student vpn", { topic: "accounts" });
    // No filter chosen, so the words still pick students, within the topic.
    expect(searchGuides).toHaveBeenCalledWith("student vpn", LIMIT, null, ["accounts"]);
    expect(within(audienceGrid()).getByRole("row", { selected: true }).textContent).toMatch(/^Students/);
    expect(within(audienceGrid()).getByRole("row", { name: /^All,/ })).toBeTruthy();
    // All keeps the topic and stops the words from picking an audience.
    await userEvent.setup().click(within(audienceGrid()).getByRole("row", { name: /^All,/ }));
    expect(router.push).toHaveBeenCalledWith("/search?q=student+vpn&audience=all&topic=accounts");
    expect(within(topicNav()).getByRole("link", { name: /^All topics/ }).getAttribute("href")).toBe("/search?q=student+vpn");
    expect(screen.getByRole("status").textContent).toMatch(/^Showing guides for students, because your search mentions students\./);
    expect(within(screen.getByRole("status")).getByRole("link", { name: "Search all audiences" }).getAttribute("href"))
      .toBe("/search?q=student+vpn&audience=all&topic=accounts");
  });

  it("links the chosen Audience choice to the page itself before it hydrates, even when the search's words chose it", async () => {
    found([{ ...results[0], audience: "students" }], "students");
    // ?audience=students would be another search: the whole query for both groups, with no tiers.
    expect(await serverAudienceLinks("student email")).toEqual([
      ["/search?q=student+email&audience=all", null],
      ["/search?q=student+email", "page"],
      ["/search?q=student+email&audience=faculty-staff", null],
    ]);
    expect(await serverAudienceLinks("student email", { topic: "accounts" })).toEqual([
      ["/search?q=student+email&audience=all&topic=accounts", null],
      ["/search?q=student+email&topic=accounts", "page"],
      ["/search?q=student+email&audience=faculty-staff&topic=accounts", null],
    ]);
    // A chosen filter is in the address already.
    found(results);
    expect(await serverAudienceLinks("vpn", { audience: "students" })).toEqual([
      ["/search?q=vpn", null],
      ["/search?q=vpn&audience=students", "page"],
      ["/search?q=vpn&audience=faculty-staff", null],
    ]);
  });

  it("keeps the chosen topic listed, at 0, when nothing in it matches, and offers every topic", async () => {
    vi.mocked(searchGuides).mockImplementation(async (_query, _limit, _audience, topicSlugs) => ({
      results: topicSlugs ? [] : results, inferredAudience: null, taggedLeftOut: false, otherLeftOut: false,
    }));
    const { container } = await renderSearchPage("vpn", { topic: "email" });
    expect(count().textContent).toBe("No guides in Email and calendar match “vpn”");
    expect(named(within(topicNav()).getByRole("link", { current: "page" }))).toBe("Email and calendar, 0 guides");
    expect(screen.getByRole("link", { name: "Search all topics" }).getAttribute("href")).toBe("/search?q=vpn");
    expect(screen.queryByRole("link", { name: "Search all audiences" })).toBeNull();
    // The words were fine: it says the other topics match, with no spelling advice, and no
    // unrelated suggestions or Help Desk panel whose headings would outweigh the result count.
    expect(screen.getByText("Nothing in Email and calendar matches your search, but 2 guides in other topics do.")).toBeTruthy();
    expect(screen.queryByText(/Check the spelling/)).toBeNull();
    expect(screen.queryByRole("region", { name: "Contact the Help Desk" })).toBeNull();
    expect(screen.getAllByRole("heading", { level: 2 }).map(spoken).filter((h) => !h?.startsWith("Filters"))).toEqual([
      "Refine results",
      "No guides in Email and calendar match “vpn”",
    ]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("gives the chosen topic the count it lists, even when the counts are capped before its guides", async () => {
    // The search in every topic finds more than 50, none of the first 50 in Accounts; Accounts' own search lists 3.
    const many = Array.from({ length: LIMIT }, (_, i) => ({ ...results[1], slug: `campus-wifi-${i}`, title: `Guide ${i}` }));
    const inAccounts = Array.from({ length: 3 }, (_, i) => ({ ...results[0], slug: `borrow-a-laptop-${i}`, title: `Laptop ${i}` }));
    vi.mocked(getTopicMemberships).mockImplementation(async (slugs) =>
      slugs.map((slug) => ({ articleSlug: slug, topicSlug: slug.startsWith("borrow") ? "accounts" : "network" })));
    vi.mocked(searchGuides).mockImplementation(async (_query, _limit, _audience, topicSlugs) => ({
      results: topicSlugs ? inAccounts : many, inferredAudience: null, taggedLeftOut: false, otherLeftOut: false,
    }));
    await renderSearchPage("guide", { topic: "accounts" });
    expect(count().textContent).toBe("3 guides in Accounts and passwords match “guide”");
    expect(named(within(topicNav()).getByRole("link", { current: "page" }))).toBe("Accounts and passwords, 3 guides");
    expect(within(refine()).getByText("Counts are of the first 50 matches.")).toBeTruthy();
  });

  it("says when the counts are of only the first matches", async () => {
    const many = Array.from({ length: LIMIT }, (_, i) => ({ ...results[1], slug: `guide-${i}`, title: `Guide ${i}` }));
    found(many);
    await renderSearchPage("guide");
    expect(count().textContent).toBe("Showing the first 50 matches for “guide”.");
    expect(within(refine()).getByText("Counts are of the first 50 matches.")).toBeTruthy();
    expect(named(within(topicNav()).getByRole("link", { name: /^All topics/ }))).toBe("All topics, 50 guides");
  });
});

describe("the search page's Filters on phones", () => {
  it("puts the same choices in a closed HeroUI Disclosure that says how many filters are on", async () => {
    const { container } = await renderSearchPage("vpn", { topic: "network", audience: "students" });
    const trigger = screen.getByRole("button", { name: /^Filters/ });
    expect(named(trigger)).toBe("Filters, 2 active. Students, Wi-Fi and network");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.closest("h2")).toBeTruthy();
    const disclosure = trigger.closest(".disclosure, [data-slot='disclosure']") ?? trigger.parentElement!.parentElement!;
    expect(disclosure.className).toContain("tablet:hidden");
    await userEvent.setup().click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getAllByRole("grid", { name: "Audience" })).toHaveLength(2);
    // On a phone the wide-screen column is hidden (max-tablet:hidden), so only one set of choices is there.
    refine().style.display = "none";
    expect(screen.getAllByRole("grid", { name: "Audience" })).toHaveLength(1);
    expect(screen.getByRole("navigation", { name: "Topic" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("comes before the result count, so the results' headings follow the count", async () => {
    await renderSearchPage("vpn");
    const trigger = screen.getByRole("button", { name: /^Filters/ });
    expect(named(trigger)).toBe("Filters. All audiences, all topics");
    expect(trigger.compareDocumentPosition(count()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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
    expect(searchGuides).toHaveBeenCalledWith("student", LIMIT, null, null);
    const heading = count();
    expect(heading.textContent).toBe("2 guides match “student”");
    const notice = screen.getByRole("status");
    expect(notice.textContent?.replace(/\s+/g, " ")).toBe(
      "Showing guides for students first, then guides for everyone, because your search mentions students. Search all audiences",
    );
    // Read after the count when the count takes focus after a search.
    expect(heading.getAttribute("aria-describedby")).toBe(notice.id);
    expect(within(notice).getByRole("link", { name: "Search all audiences" }).getAttribute("href")).toBe("/search?q=student&audience=all");
    // 44px to tap on phones and on touch screens of any width, such as a tablet.
    for (const link of [within(notice).getByRole("link", { name: "Search all audiences" })]) {
      expect(link.className.split(" ")).toEqual(expect.arrayContaining(["touch:inline-flex", "touch:min-h-11", "touch:items-center"]));
    }
    expect(screen.getAllByRole("heading", { level: 3 }).map(spoken).slice(-2))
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
    expect(searchGuides).toHaveBeenCalledWith("student", LIMIT, "all", null);
    // The search listed is already for every audience, so it isn't run twice.
    expect(searchGuides).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("status")).toBeNull();
    expect(count().getAttribute("aria-describedby")).toBeNull();
    expect(screen.queryByRole("link", { name: /all audiences/ })).toBeNull();
  });

  it("links a filtered search for every audience with ?audience=all only when the words would pick one", async () => {
    await renderSearchPage("student vpn", { audience: "faculty-staff" });
    expect(searchGuides).toHaveBeenCalledWith("student vpn", LIMIT, "faculty-staff", null);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("link", { name: "Show all audiences" }).getAttribute("href")).toBe("/search?q=student+vpn&audience=all");
  });

  it("says which guides were left out when the search finds nothing, and offers every audience", async () => {
    found([], "students", { otherLeftOut: true });
    await renderSearchPage("student zebra");
    expect(count().textContent).toBe("No guides match “student zebra”");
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
    expect(count().getAttribute("aria-describedby")).toBeNull();
    // Every audience would find nothing too, so it isn't offered.
    expect(screen.queryByRole("link", { name: "Search all audiences" })).toBeNull();
  });
});
