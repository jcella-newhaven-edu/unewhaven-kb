import type { ComponentProps } from "react";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ResultsHeading } from "@/app/search/search-focus";
import { SearchProvider, SearchTrigger } from "@/components/SearchDialog";
import type { SearchResult } from "@/lib/data/search";

const router = vi.hoisted(() => ({
  push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn(),
}));
const submitSearch = vi.hoisted(() => vi.fn<(form: FormData) => Promise<void>>());

vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => router,
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/app/search/actions", () => ({ submitSearch }));
// next/link needs the app router to navigate, which jsdom hasn't got. This stand-in does what it
// does: after the link's own onClick, a plain click in the same tab that nothing else stopped calls
// onNavigate and, unless that cancels it, navigates with the router.
vi.mock("next/link", () => ({
  default: ({ onNavigate, onClick, href, ...props }: ComponentProps<"a"> & { href: string; onNavigate?: (event: { preventDefault(): void }) => void }) => (
    <a
      {...props}
      href={href}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        let cancelled = false;
        onNavigate?.({ preventDefault: () => { cancelled = true; } });
        if (!cancelled) router.push(href);
      }}
    />
  ),
}));

type FetchCall = { query: string; signal: AbortSignal; resolve: (response: Response) => void };
let calls: FetchCall[];

function article(slug: string, title: string): SearchResult {
  return { slug, title, summary: `About ${title}`, topicSlug: "it", topicTitle: "IT Services", topicIcon: "book-open", audience: "everyone" };
}

/** A response as /api/search sends it: no audience picked from the search's words unless given. */
function sent(body: { results: unknown[]; inferredAudience?: unknown; taggedLeftOut?: boolean; otherLeftOut?: boolean }) {
  return { inferredAudience: null, taggedLeftOut: false, otherLeftOut: false, ...body };
}

function callsFor(query: string) {
  return calls.filter((call) => call.query === query);
}

/** Answers one /api/search request and lets the component handle the response. */
async function respond(call: FetchCall | undefined, body: unknown, status = 200) {
  if (!call) throw new Error("No search request to answer.");
  await act(async () => {
    call.resolve(Response.json(body, { status }));
    await vi.advanceTimersByTimeAsync(0);
  });
}

async function advance(ms: number) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

async function openSearch() {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  render(<SearchProvider><SearchTrigger>Open search</SearchTrigger></SearchProvider>);
  await user.click(screen.getByRole("button", { name: "Open search" }));
  const dialog = screen.getByRole("dialog");
  const input = within(dialog).getByRole("searchbox", { name: "Search guides" });
  return { user, dialog, input };
}

/** Opens the dialog and answers its suggestions request with no articles. */
async function openWithSuggestions(suggestions: SearchResult[] = []) {
  const opened = await openSearch();
  await advance(0);
  await respond(callsFor("")[0], sent({ results: suggestions }));
  return opened;
}

/** Types a query, waits out the debounce, and answers it. */
async function search(user: ReturnType<typeof userEvent.setup>, input: HTMLElement, text: string, results: SearchResult[]) {
  await user.type(input, text);
  await advance(150);
  const query = (input as HTMLInputElement).value;
  await respond(callsFor(query).at(-1), sent({ results }));
}

// Skips the screen-reader-only live region, which repeats the visible message.
const visibleOnly = "script, style, [role=status]";

function optionNames() {
  return screen.queryAllByRole("option").map((option) => option.textContent);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  calls = [];
  vi.stubGlobal("fetch", vi.fn((input: string, init?: RequestInit) => new Promise<Response>((resolve) => {
    const url = new URL(input, "http://localhost");
    calls.push({ query: url.searchParams.get("q") ?? "", signal: init!.signal!, resolve });
  })));
  router.push.mockReset();
  submitSearch.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("SearchDialog", () => {
  it("loads suggestions straight away and debounces typed queries", async () => {
    const { user, input } = await openSearch();
    await advance(0);
    expect(calls.map(({ query }) => query)).toEqual([""]);
    await respond(calls[0], sent({ results: [article("wifi", "Campus Wi-Fi")] }));
    expect(screen.getByRole("listbox", { name: "Recently updated" })).toBeTruthy();

    await user.type(input, "vpn");
    await advance(149);
    expect(calls.map(({ query }) => query)).toEqual([""]);
    await advance(1);
    // Only the settled query is requested, not each keystroke.
    expect(calls.map(({ query }) => query)).toEqual(["", "vpn"]);
    await respond(calls[1], sent({ results: [article("vpn", "Connect to the VPN")] }));

    expect(screen.getByRole("listbox", { name: "Guides" })).toBeTruthy();
    expect(optionNames()).toEqual([expect.stringContaining("Connect to the VPN")]);
    expect(screen.getByRole("status").textContent).toBe("1 matching guide.");
    // The typed word is highlighted in the result.
    const marks = screen.getByRole("option").querySelectorAll("mark");
    expect([...marks].map((mark) => mark.textContent)).toEqual(["VPN", "VPN"]);
  });

  it("highlights typed words only where a word starts, as the server's prefix search matches", async () => {
    const { user, input } = await openWithSuggestions();
    await search(user, input, "pho on print", [
      { ...article("phone", "Connect your phone online"), summary: "Print on campus (reprint jobs)." },
    ]);
    const marks = screen.getByRole("option").querySelectorAll("mark");
    // "on" is a word search ignores, so it marks neither "on" nor "online".
    expect([...marks].map((mark) => mark.textContent)).toEqual(["pho", "Print"]);
  });

  it("shows each result's topic, with its icon, and keeps the title first in the option's name", async () => {
    const { user, input } = await openWithSuggestions();
    await search(user, input, "vpn", [{ ...article("vpn", "Connect to the VPN"), topicTitle: "Wi-Fi and network", topicIcon: "wifi", audience: "students" }]);
    const option = screen.getByRole("option");
    expect(option.textContent?.replace(/\s+/g, " ").trim()).toMatch(/^Connect to the VPN, For students Wi-Fi and network/);
    expect(within(option).getByText("Wi-Fi and network").parentElement?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    expect(option.querySelector("[data-slot='chip']")?.textContent?.trim()).toBe("For students");
  });

  it("makes the clear button a 44px target on phones and touch screens", async () => {
    const { dialog } = await openWithSuggestions();
    const clear = dialog.querySelector("[data-slot='search-field-clear-button'], [slot='clear']")!;
    for (const c of ["touch:size-11", "touch:-my-3", "touch:rounded-full"]) expect(clear.className).toContain(c);
  });

  it("keeps the previous results on screen while a new query is pending", async () => {
    const { user, input } = await openWithSuggestions();
    await search(user, input, "vpn", [article("vpn", "Connect to the VPN")]);

    await user.type(input, " mac");
    await advance(150);
    expect(callsFor("vpn mac")).toHaveLength(1);
    // Still waiting on the server: the old list stays, marked busy.
    expect(optionNames()).toEqual([expect.stringContaining("Connect to the VPN")]);
    expect(screen.getByRole("listbox").closest("[aria-busy]")?.getAttribute("aria-busy")).toBe("true");

    await respond(callsFor("vpn mac")[0], sent({ results: [article("vpn-mac", "VPN on macOS")] }));
    expect(optionNames()).toEqual([expect.stringContaining("VPN on macOS")]);
    expect(screen.getByRole("listbox").closest("[aria-busy]")?.getAttribute("aria-busy")).toBe("false");
  });

  it("ignores a response that arrives after a newer query's response", async () => {
    const { user, input } = await openWithSuggestions();
    await user.type(input, "print");
    await advance(150);
    await user.type(input, "er");
    await advance(150);
    const [older] = callsFor("print");
    const [newer] = callsFor("printer");
    expect(older.signal.aborted).toBe(true);

    await respond(newer, sent({ results: [article("printer", "Add a printer")] }));
    await respond(older, sent({ results: [article("print-quota", "Print quota")] }));

    expect(optionNames()).toEqual([expect.stringContaining("Add a printer")]);
  });

  it("shows an error with a retry button when the search fails", async () => {
    const { user, input } = await openWithSuggestions();
    await user.type(input, "vpn");
    await advance(150);
    await respond(callsFor("vpn")[0], { error: "Search is busy." }, 503);

    expect(screen.getByText("Could not load search results.", { ignore: visibleOnly })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Could not load search results.");
    expect(screen.queryByRole("listbox")).toBeNull();

    // 44px tall on phones and touch screens, as every button is.
    expect(screen.getByRole("button", { name: "Retry search" }).className.split(/\s+/)).toContain("touch:h-11");
    await user.click(screen.getByRole("button", { name: "Retry search" }));
    // A retry runs without the typing delay.
    await advance(0);
    expect(callsFor("vpn")).toHaveLength(2);
    await respond(callsFor("vpn")[1], sent({ results: [article("vpn", "Connect to the VPN")] }));

    expect(screen.queryByText("Could not load search results.", { ignore: visibleOnly })).toBeNull();
    expect(optionNames()).toEqual([expect.stringContaining("Connect to the VPN")]);
  });

  it("labels a result written for one audience, and none written for everyone", async () => {
    const { user, input } = await openWithSuggestions();
    await search(user, input, "laptop", [
      { ...article("lab-laptops", "Borrow a lab laptop"), audience: "students" },
      { ...article("grades", "Submit final grades"), audience: "faculty_staff" },
      article("wifi-laptop", "Laptop Wi-Fi"),
    ]);
    const options = screen.getAllByRole("option");
    expect(options.map((option) => option.querySelector("[data-audience]")?.textContent?.replace(/^, */, "").trim() ?? null))
      .toEqual(["For students", "For faculty and staff", null]);
  });

  it("says why one audience's guides come first, and announces it with the count", async () => {
    const { user, input, dialog } = await openWithSuggestions();
    await user.type(input, "student");
    await advance(150);
    await respond(callsFor("student").at(-1), sent({
      results: [{ ...article("lab-laptops", "Borrow a lab laptop"), audience: "students" }, article("wifi", "Campus Wi-Fi")],
      inferredAudience: "students",
    }));

    expect(within(dialog).getByText("Showing guides for students first, then guides for everyone.", { ignore: visibleOnly })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("2 matching guides. Showing guides for students first, then guides for everyone.");
    expect(optionNames()).toEqual([expect.stringContaining("Borrow a lab laptop"), expect.stringContaining("Campus Wi-Fi")]);
  });

  it("opens the same search for every audience from 'Search all audiences'", async () => {
    const { user, input } = await openWithSuggestions();
    await user.type(input, "faculty email");
    await advance(150);
    await respond(callsFor("faculty email").at(-1), sent({
      results: [{ ...article("mail", "Set up faculty email"), audience: "faculty_staff" }, article("phone-mail", "Email on phones")],
      inferredAudience: "faculty_staff",
    }));
    expect(screen.getByText("Showing guides for faculty and staff first, then guides for everyone.", { ignore: visibleOnly })).toBeTruthy();
    // A link, like the results page's, so it can open in a new tab and is announced as one.
    const link = screen.getByRole("link", { name: "Search all audiences" });
    expect(link.getAttribute("href")).toBe("/search?q=faculty+email&audience=all");
    // Underlined, so it isn't told apart from the muted sentence by colour alone, and 44px to tap.
    expect(link.className.split(" ")).toEqual(expect.arrayContaining(["underline", "touch:min-h-11"]));

    await user.click(link);
    expect(router.push).toHaveBeenCalledExactlyOnceWith("/search?q=faculty+email&audience=all");
    expect(screen.queryByRole("dialog")).toBeNull();
    // A new search: the results page moves focus to its result count.
    render(<ResultsHeading key="all:faculty email">2 guides match “faculty email”</ResultsHeading>);
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2 }));
  });

  it("keeps the dialog open when 'Search all audiences' opens in a new tab", async () => {
    const { user, input } = await openWithSuggestions();
    await user.type(input, "faculty email");
    await advance(150);
    await respond(callsFor("faculty email").at(-1), sent({ results: [article("mail", "Set up email")], inferredAudience: "faculty_staff" }));

    await user.keyboard("{Control>}");
    await user.click(screen.getByRole("link", { name: "Search all audiences" }));
    await user.keyboard("{/Control}");
    expect(router.push).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("closes itself when the editor's unsaved changes guard stops 'Search all audiences' to ask first", async () => {
    const { user, input } = await openWithSuggestions();
    await user.type(input, "faculty email");
    await advance(150);
    await respond(callsFor("faculty email").at(-1), sent({ results: [article("mail", "Set up email")], inferredAudience: "faculty_staff" }));
    // As app/admin/unsaved-changes.tsx does, before the link sees the click.
    const guard = (event: MouseEvent) => event.preventDefault();
    document.addEventListener("click", guard, true);
    try {
      await user.click(screen.getByRole("link", { name: "Search all audiences" }));
    } finally {
      document.removeEventListener("click", guard, true);
    }
    expect(router.push).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says which guides were left out when a search that picks an audience finds nothing", async () => {
    const { user, input, dialog } = await openWithSuggestions();
    await user.type(input, "staff zebra");
    await advance(150);
    await respond(callsFor("staff zebra").at(-1), sent({ results: [], inferredAudience: "faculty_staff", otherLeftOut: true }));
    expect(within(dialog).getByText("Guides only for students were left out.", { ignore: visibleOnly })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("No guides match “staff zebra”. Guides only for students were left out.");
    expect(within(dialog).getByRole("link", { name: "Search all audiences" })).toBeTruthy();
  });

  it("says only what was listed or left out", async () => {
    const { user, input, dialog } = await openWithSuggestions();
    await user.type(input, "student zebra");
    await advance(150);
    // No guide for students listed: no "first".
    await respond(callsFor("student zebra").at(-1), sent({ results: [article("zebra", "Zebra crossings")], inferredAudience: "students" }));
    expect(within(dialog).getByText("No guides for students match. Showing guides for everyone.", { ignore: visibleOnly })).toBeTruthy();

    await user.type(input, "s");
    await advance(150);
    // Guides tagged for students that match only "student" were left out.
    await respond(callsFor("student zebras").at(-1), sent({ results: [], inferredAudience: "students", taggedLeftOut: true, otherLeftOut: true }));
    expect(within(dialog).getByText("Some matching guides were left out.", { ignore: visibleOnly })).toBeTruthy();

    await user.type(input, "s");
    await advance(150);
    // Nothing listed and nothing left out: nothing to say, and nothing to search again for.
    await respond(callsFor("student zebrass").at(-1), sent({ results: [], inferredAudience: "students" }));
    expect(screen.getByRole("status").textContent).toBe("No guides match “student zebrass”.");
    expect(within(dialog).queryByRole("link", { name: "Search all audiences" })).toBeNull();
  });

  it("shows no audience note for a search that picks none", async () => {
    const { user, input } = await openWithSuggestions();
    await search(user, input, "vpn", [article("vpn", "Connect to the VPN")]);
    expect(screen.queryByRole("link", { name: "Search all audiences" })).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("1 matching guide.");
  });

  it("treats an unknown inferred audience as a malformed response", async () => {
    const { user, input } = await openWithSuggestions();
    await user.type(input, "student");
    await advance(150);
    await respond(callsFor("student")[0], sent({ results: [], inferredAudience: "everyone" }));
    expect(screen.getByText("Could not load search results.", { ignore: visibleOnly })).toBeTruthy();
  });

  it("treats an unknown audience as a malformed response", async () => {
    const { user, input } = await openWithSuggestions();
    await user.type(input, "vpn");
    await advance(150);
    await respond(callsFor("vpn")[0], sent({ results: [{ ...article("vpn", "Connect to the VPN"), audience: "alumni" }] }));

    expect(screen.getByText("Could not load search results.", { ignore: visibleOnly })).toBeTruthy();
  });

  it("treats a response without what the audience picked from the search's words as malformed", async () => {
    const { user, input } = await openWithSuggestions();
    for (const [query, body] of [
      ["vpn", { results: [article("vpn", "Connect to the VPN")] }],
      ["vpn ", { results: [article("vpn", "Connect to the VPN")], inferredAudience: null }],
      ["vpn m", { results: [article("vpn", "Connect to the VPN")], inferredAudience: null, taggedLeftOut: false }],
    ] as const) {
      await user.clear(input);
      await user.type(input, query);
      await advance(150);
      expect(screen.queryByText("Could not load search results.", { ignore: visibleOnly })).toBeNull();
      await respond(callsFor(query).at(-1), body);
      expect(screen.getByText("Could not load search results.", { ignore: visibleOnly })).toBeTruthy();
    }
  });

  it("treats a result without its topic icon or audience as malformed", async () => {
    const { user, input } = await openWithSuggestions();
    const noIcon: Partial<SearchResult> = article("vpn", "Connect to the VPN");
    delete noIcon.topicIcon;
    const noAudience: Partial<SearchResult> = article("vpn", "Connect to the VPN");
    delete noAudience.audience;
    for (const [query, result] of [["vpn", noIcon], ["vpn m", noAudience]] as const) {
      await user.clear(input);
      await user.type(input, query);
      await advance(150);
      expect(screen.queryByText("Could not load search results.", { ignore: visibleOnly })).toBeNull();
      await respond(callsFor(query).at(-1), sent({ results: [result] }));
      expect(screen.getByText("Could not load search results.", { ignore: visibleOnly })).toBeTruthy();
    }
  });

  it("treats a malformed response as a failure", async () => {
    const { user, input } = await openWithSuggestions();
    await user.type(input, "vpn");
    await advance(150);
    await respond(callsFor("vpn")[0], { results: [{ slug: "vpn" }] });

    expect(screen.getByText("Could not load search results.", { ignore: visibleOnly })).toBeTruthy();
  });

  it("offers ways to get help only when a query matches nothing", async () => {
    const { user, input, dialog } = await openWithSuggestions();
    expect(within(dialog).queryByRole("region", { name: "Contact the Help Desk" })).toBeNull();

    await search(user, input, "zzz", []);
    expect(screen.getByText("No guides match “zzz”.", { ignore: visibleOnly })).toBeTruthy();
    const help = within(dialog).getByRole("region", { name: "Contact the Help Desk" });
    expect(within(help).getByRole("heading", { level: 3 })).toBeTruthy();
    expect(within(help).getByRole("link", { name: "Submit a ticket" })).toBeTruthy();
    // The page behind the dialog isn't what the visitor needs help with.
    expect(within(help).queryByRole("button", { name: "Copy link to this page" })).toBeNull();
    // The teams sit one level below the panel's heading.
    expect(within(help).getAllByRole("heading", { level: 4 }).map((h) => h.textContent)).toEqual([
      "Faculty and staff: Help Desk",
      "Students: Student Technical Support",
    ]);
    expect(within(help).getByRole("link", { name: "help@newhaven.edu, Help Desk" })).toHaveProperty("href", "mailto:help@newhaven.edu");
    // The message and panel scroll on their own, so the search field and footer stay in view.
    expect(help.parentElement!.className).toContain("overflow-y-auto");
    expect(help.parentElement!.className).toContain("max-h-[max(50dvh,calc(100dvh-24rem))]");
  });

  it("drops the typed query's results when the query is cleared", async () => {
    const { user, input } = await openWithSuggestions([article("wifi", "Campus Wi-Fi")]);
    await search(user, input, "vpn", [article("vpn", "Connect to the VPN")]);
    expect(optionNames()).toEqual([expect.stringContaining("Connect to the VPN")]);

    await user.clear(input);
    // Results for the old query disappear right away; suggestions load without a delay.
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByText("Searching…", { ignore: visibleOnly })).toBeTruthy();
    await advance(0);
    const suggestions = callsFor("");
    expect(suggestions).toHaveLength(2);
    await respond(suggestions[1], sent({ results: [article("wifi", "Campus Wi-Fi")] }));

    expect(screen.getByRole("listbox", { name: "Recently updated" })).toBeTruthy();
    expect(optionNames()).toEqual([expect.stringContaining("Campus Wi-Fi")]);
  });

  it("opens the selected result with the arrow keys and Enter", async () => {
    const { user, input } = await openWithSuggestions();
    await search(user, input, "vpn", [
      article("vpn", "Connect to the VPN"),
      article("vpn-mac", "VPN on macOS"),
    ]);

    await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");

    expect(router.push).toHaveBeenCalledExactlyOnceWith("/articles/vpn-mac");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("runs the search action from 'See all results'", async () => {
    submitSearch.mockResolvedValue(undefined);
    const { user, input } = await openWithSuggestions();
    await user.type(input, "  vpn ");

    // HeroUI's pill, 44px tall on phones and touch screens. A button: it runs the search action,
    // which records a search that finds nothing.
    const seeAll = screen.getByRole("button", { name: "See all results" });
    expect(seeAll.className.split(" ")).toEqual(expect.arrayContaining(["button", "touch:h-11"]));
    await user.click(seeAll);
    await advance(0);

    expect(submitSearch).toHaveBeenCalledOnce();
    expect(submitSearch.mock.calls[0][0].get("q")).toBe("vpn");
    expect(router.push).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("falls back to a router navigation when the search action can't run", async () => {
    submitSearch.mockRejectedValue(new TypeError("Failed to fetch"));
    const { user, input } = await openWithSuggestions();
    await user.type(input, "wi fi");

    await user.click(screen.getByRole("button", { name: "See all results" }));
    await advance(0);

    expect(submitSearch).toHaveBeenCalledOnce();
    expect(router.push).toHaveBeenCalledExactlyOnceWith("/search?q=wi+fi");
  });

  it("opens with Ctrl+K or / and closes with Escape", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<SearchProvider><input aria-label="Other field" /></SearchProvider>);

    await user.keyboard("{Control>}k{/Control}");
    expect(screen.getByRole("dialog")).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();

    // "/" is left alone while typing in a field.
    await user.type(screen.getByRole("textbox", { name: "Other field" }), "/");
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(document.body);
    await user.keyboard("/");
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});
