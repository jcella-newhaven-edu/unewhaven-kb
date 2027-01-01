import type { JSONContent } from "@tiptap/core";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AccessibilityPage from "@/app/accessibility/page";
import NotFound from "@/app/not-found";
import { markSearchSubmitted, ResultsHeading, SearchFormElement } from "@/app/search/search-focus";
import { prepareArticleBody } from "@/components/ArticleBody";
import { ArticleText } from "@/components/ArticlePresentation";
import Footer from "@/components/Footer";
import NeedMoreHelp from "@/components/NeedMoreHelp";
import { SearchProvider, SearchTrigger } from "@/components/SearchDialog";
import type { SearchResult } from "@/lib/data/search";
import { IT_SUPPORT_URL, KACE_PORTAL_URL } from "@/lib/site-links";
import { axeViolations } from "./axe";
import { setClipboard } from "./clipboard";

const router = vi.hoisted(() => ({
  push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn(),
}));
const submitSearch = vi.hoisted(() => vi.fn<(form: FormData) => Promise<void>>());
// undefined: the page uses the real LAST_REVIEWED. A test sets another value to try it.
const review = vi.hoisted(() => ({ lastReviewed: undefined as string | null | undefined }));

vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => router,
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/app/search/actions", () => ({ submitSearch }));
vi.mock("@/app/accessibility/last-reviewed", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/app/accessibility/last-reviewed")>();
  return {
    reviewDate: actual.reviewDate,
    get LAST_REVIEWED() {
      return review.lastReviewed === undefined ? actual.LAST_REVIEWED : review.lastReviewed;
    },
  };
});
// The suggestions load from the database at request time.
vi.mock("@/app/not-found-suggestions", () => ({ default: () => null }));

const text = (value: string): JSONContent => ({ type: "text", text: value });
const paragraph = (value: string): JSONContent => ({ type: "paragraph", content: [text(value)] });
const heading = (level: 2 | 3, value: string): JSONContent => ({ type: "heading", attrs: { level }, content: [text(value)] });
const tabs = (...labels: string[]): JSONContent => ({
  type: "articleTabs",
  content: labels.map((label) => ({ type: "articleTab", attrs: { label }, content: [paragraph(`${label} steps.`)] })),
});

const table = (rows: string[][]): JSONContent => ({
  type: "table",
  content: rows.map((cells, index) => ({
    type: "tableRow",
    content: cells.map((cell) => ({ type: index ? "tableCell" : "tableHeader", content: [paragraph(cell)] })),
  })),
});

const article: JSONContent = {
  type: "doc",
  content: [
    tabs("Students", "Staff"),
    heading(2, "Install the app"),
    paragraph("Pick your device."),
    tabs("Windows", "Mac"),
    tabs("Phone", "Tablet"),
    { type: "codeBlock", attrs: { language: "powershell" }, content: [text("Get-Service | Where-Object Status -eq Running")] },
    { type: "codeBlock", content: [text("ipconfig /all")] },
    {
      type: "articleAccordion",
      content: [
        { type: "articleAccordionItem", attrs: { title: "Before you start" }, content: [heading(3, "Inside a section"), tabs("A", "B")] },
        { type: "articleAccordionItem", attrs: { title: "" }, content: [paragraph("Untitled section.")] },
      ],
    },
    { type: "articleAlert", attrs: { status: "warning", title: "Heads up" }, content: [paragraph("Save your work first.")] },
    { type: "articleAlert", attrs: { status: "accent" }, content: [paragraph("A plain note.")] },
    { type: "image", attrs: { src: "https://www.newhaven.edu/example.png", alt: "The sign-in page" } },
    { type: "orderedList", content: [{ type: "listItem", content: [paragraph("First step.")] }] },
    { type: "bulletList", content: [{ type: "listItem", content: [paragraph("A point.")] }] },
    { type: "blockquote", content: [paragraph("A quote.")] },
    table([["Device", "App"], ["Windows", "GlobalProtect"], ["Mac", "GlobalProtect"]]),
    { type: "paragraph", content: [{ type: "text", text: "A link", marks: [{ type: "link", attrs: { href: "https://www.newhaven.edu/" } }] }] },
  ],
};

beforeEach(() => {
  router.push.mockReset();
  submitSearch.mockReset();
});

describe("axe checks", () => {
  it("report real problems", async () => {
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    const { container } = render(<main><img src="https://www.newhaven.edu/example.png" /><button type="button" /></main>);
    expect((await axeViolations(container)).map(({ id }) => id).sort()).toEqual(["button-name", "image-alt"]);
  });
});

describe("article bodies", () => {
  it("make code blocks reachable by keyboard and name them", () => {
    render(<ArticleText body={prepareArticleBody(article).content} />);
    const blocks = screen.getAllByRole("region", { name: /^Code example/ });
    expect(blocks.map((block) => block.getAttribute("aria-label"))).toEqual(["Code example (powershell)", "Code example"]);
    for (const block of blocks) {
      expect(block.tagName).toBe("PRE");
      expect(block.tabIndex).toBe(0);
    }
  });

  it("name each tab set after the heading before it, keeping the names distinct", () => {
    const { content } = prepareArticleBody(article);
    const labels: string[] = [];
    const walk = (node: JSONContent) => {
      if (node.type === "articleTabs") labels.push(node.attrs?.accessibleLabel);
      node.content?.forEach(walk);
    };
    walk(content);
    expect(labels).toEqual(["Guide tabs 1", "Install the app tabs", "Install the app tabs 2", "Inside a section tabs"]);

    // The tab set in the closed accordion section is hidden from screen readers until it opens.
    render(<ArticleText body={content} />);
    expect(screen.getAllByRole("tablist").map((list) => list.getAttribute("aria-label"))).toEqual(labels.slice(0, 3));
  });

  it("don't let a heading inside a panel name a later tab set", () => {
    const { content } = prepareArticleBody({
      type: "doc",
      content: [
        { type: "articleTabs", content: [{ type: "articleTab", attrs: { label: "One" }, content: [heading(3, "In a tab")] }, { type: "articleTab", attrs: { label: "Two" }, content: [paragraph("x")] }] },
        tabs("Later", "Set"),
      ],
    });
    expect(content.content?.map((node) => node.attrs?.accessibleLabel)).toEqual(["Guide tabs 1", "Guide tabs 2"]);
  });

  it("show tables with a header row in a named region that scrolls by keyboard", () => {
    const { content } = prepareArticleBody({
      type: "doc",
      content: [table([["A"], ["1"]]), heading(2, "Compare plans"), table([["Plan", "Storage"], ["Basic", "5 GB"]]), table([["B"], ["2"]])],
    });
    expect(content.content?.filter((node) => node.type === "table").map((node) => node.attrs?.accessibleLabel))
      .toEqual(["Guide table 1", "Compare plans table", "Compare plans table 2"]);

    render(<ArticleText body={prepareArticleBody(article).content} />);
    const region = screen.getByRole("region", { name: "Install the app table" });
    expect(region.tabIndex).toBe(0);
    const grid = within(region).getByRole("table");
    const headers = within(grid).getAllByRole("columnheader");
    expect(headers.map((header) => [header.tagName, header.getAttribute("scope"), header.textContent]))
      .toEqual([["TH", "col", "Device"], ["TH", "col", "App"]]);
    expect(headers[0].closest("thead")).not.toBeNull();
    expect(within(grid).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["Windows", "GlobalProtect", "Mac", "GlobalProtect"]);
    expect(within(grid).getAllByRole("cell")[0].closest("tbody")).not.toBeNull();
  });

  it("scale images without distorting them", () => {
    render(<ArticleText body={prepareArticleBody(article).content} />);
    const image = screen.getByRole("img", { name: "The sign-in page" });
    expect(image.className).toContain("h-auto");
    expect(image.className).toContain("max-w-full");
  });

  it("set body text, alerts and accordion sections at full size and contrast", async () => {
    const user = userEvent.setup();
    const { container } = render(<ArticleText body={prepareArticleBody(article).content} />);
    const body = container.firstElementChild as HTMLElement;
    expect(body.className).toContain("text-base");
    expect(body.className).toContain("text-foreground");
    expect(body.className).not.toContain("text-kb-muted");
    expect(screen.getByText("Save your work first.").closest("div")?.className).toContain("text-foreground");
    await user.click(screen.getByRole("button", { name: "Before you start" }));
    const section = screen.getByRole("heading", { name: "Inside a section" }).parentElement as HTMLElement;
    expect(section.className).toContain("text-foreground");
    expect(section.className).not.toContain("text-kb-muted");
  });

  it("keep tab labels on one line so they never break mid-word", () => {
    render(<ArticleText body={prepareArticleBody(article).content} />);
    for (const tab of screen.getAllByRole("tab")) {
      expect(tab.className).toContain("whitespace-nowrap");
      expect(tab.className).toContain("flex-none");
      expect(tab.className).toContain("[overflow-wrap:normal]");
    }
  });

  it("have no axe violations", async () => {
    const { container } = render(<main><ArticleText body={prepareArticleBody(article).content} /></main>);
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("search dialog", () => {
  function result(slug: string, title: string): SearchResult {
    return { slug, title, summary: `About ${title}`, topicSlug: "it", topicTitle: "IT Services", topicIcon: "book-open", audience: "everyone" };
  }

  async function openWith(results: (query: string) => SearchResult[]) {
    vi.stubGlobal("fetch", vi.fn(async (input: string) => {
      const query = new URL(input, "http://localhost").searchParams.get("q") ?? "";
      // The whole response /api/search sends; the dialog refuses one with any field missing.
      return Response.json({ results: results(query), inferredAudience: null, taggedLeftOut: false, otherLeftOut: false });
    }));
    const user = userEvent.setup();
    render(<SearchProvider><SearchTrigger>Open search</SearchTrigger></SearchProvider>);
    await user.click(screen.getByRole("button", { name: "Open search" }));
    return { user, dialog: screen.getByRole("dialog") };
  }

  it("has no axe violations with results", async () => {
    const { dialog } = await openWith(() => [result("vpn", "Connect to the VPN"), result("wifi", "Campus Wi-Fi")]);
    await within(dialog).findByRole("listbox");
    // Only the dialog: React Aria hides the page behind it with aria-hidden while its focus
    // scope keeps focus inside, which axe reports for the focusable page content.
    expect(await axeViolations(dialog)).toEqual([]);
  });

  it("has no axe violations when nothing matches", async () => {
    const { user, dialog } = await openWith(() => []);
    await user.type(within(dialog).getByRole("searchbox"), "zzz");
    await within(dialog).findByRole("region", { name: "Contact the Help Desk" }, { timeout: 2000 });
    expect(await axeViolations(dialog)).toEqual([]);
  });
});

describe("support, footer and static pages", () => {
  it("NeedMoreHelp has no axe violations, including after a failed copy", async () => {
    const { container } = render(<main><NeedMoreHelp /></main>);
    expect(await axeViolations(container)).toEqual([]);

    const user = userEvent.setup();
    setClipboard(undefined);
    await user.click(screen.getByRole("button", { name: "Copy link to this page" }));
    expect(screen.getByRole("textbox", { name: "Link to this page" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("the footer has no axe violations and links to the accessibility statement and Getting started", async () => {
    const { container } = render(<Footer />);
    expect(screen.getByRole("link", { name: "Accessibility" }).getAttribute("href")).toBe("/accessibility");
    // The header no longer links to Getting started, so the footer keeps its link.
    expect(screen.getByRole("link", { name: "Getting started" }).getAttribute("href")).toBe("/getting-started");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("the not-found page has no axe violations", async () => {
    render(<NotFound />);
    expect(screen.getByRole("heading", { level: 1, name: "We couldn’t find that page" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Contact the Help Desk" })).toBeTruthy();
    expect(await axeViolations(document.body, { page: true })).toEqual([]);
  });

  it("the accessibility statement has no axe violations and says how to report a barrier", async () => {
    render(<AccessibilityPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Accessibility" })).toBeTruthy();
    const report = screen.getByRole("region", { name: "Report a barrier" });
    expect(within(report).getByRole("link", { name: "Submit a ticket" })).toBeTruthy();
    expect(within(report).getByRole("link", { name: "all IT support contacts" })).toHaveProperty("href", IT_SUPPORT_URL);
    // The same contacts as the Help Desk panel, under the section's level 2 heading.
    expect(within(report).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "Faculty and staff: Help Desk",
      "Students: Student Technical Support",
    ]);
    expect(within(report).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      KACE_PORTAL_URL,
      "tel:+12039328324",
      "mailto:help@newhaven.edu",
      "tel:+12039328324",
      "mailto:studenttechsupport@newhaven.edu",
      IT_SUPPORT_URL,
    ]);
    expect(report.textContent).toContain("Monday to Friday, 8:30 a.m. to 4:30 p.m.");
    expect(report.textContent).toContain("Maxcy Hall, Room 109");
    expect(screen.getByText(/WCAG\) 2\.2/)).toBeTruthy();
    expect(await axeViolations(document.body, { page: true })).toEqual([]);
  });

  it("the accessibility statement shows its last review, December 23, 2026, in the site's date format", async () => {
    const { LAST_REVIEWED } = await vi.importActual<typeof import("@/app/accessibility/last-reviewed")>("@/app/accessibility/last-reviewed");
    expect(LAST_REVIEWED).toBe("2026-12-23");
    render(<AccessibilityPage />);
    const time = screen.getByText("Dec 23, 2026");
    expect(time.tagName).toBe("TIME");
    expect(time.getAttribute("datetime")).toBe("2026-12-23");
    expect(time.parentElement?.textContent).toBe("Last reviewed Dec 23, 2026.");
  });

  it("the accessibility statement says nothing about a review when there is no review date", () => {
    review.lastReviewed = null;
    try {
      render(<AccessibilityPage />);
      expect(document.body.textContent).not.toMatch(/reviewed/i);
      expect(document.querySelector("time")).toBeNull();
    } finally {
      review.lastReviewed = undefined;
    }
  });

  it.each(["2026-02-31", "2027-02-29", "2026-04-31", "2026-13-01", "2026-00-10", "2026-1-05", "26-01-05"])(
    "the accessibility statement leaves out an impossible review date such as %s",
    (day) => {
      review.lastReviewed = day;
      try {
        render(<AccessibilityPage />);
        expect(document.body.textContent).not.toMatch(/reviewed/i);
        expect(document.querySelector("time")).toBeNull();
      } finally {
        review.lastReviewed = undefined;
      }
    },
  );

  it("reads a review day as that UTC date, including a leap day", async () => {
    const { reviewDate } = await vi.importActual<typeof import("@/app/accessibility/last-reviewed")>("@/app/accessibility/last-reviewed");
    expect(reviewDate("2028-02-29")?.toISOString()).toBe("2028-02-29T00:00:00.000Z");
    expect(reviewDate("2027-12-31")?.toISOString()).toBe("2027-12-31T00:00:00.000Z");
    expect(reviewDate("2026-02-31")).toBeNull();
    expect(reviewDate(null)).toBeNull();
  });

  it("the accessibility statement shows a later review date as that calendar day, whatever the time zone", () => {
    // Tests run in America/New_York. Midnight UTC on January 1 is still December 31 there, so a
    // date read as midnight UTC and shown in local time would be a day early.
    review.lastReviewed = "2028-01-01";
    try {
      render(<AccessibilityPage />);
      const time = screen.getByText("Jan 1, 2028");
      expect(time.tagName).toBe("TIME");
      expect(time.getAttribute("datetime")).toBe("2028-01-01");
      expect(time.parentElement?.textContent).toBe("Last reviewed Jan 1, 2028.");
    } finally {
      review.lastReviewed = undefined;
    }
  });
});

describe("search results focus", () => {
  it("leaves focus alone when the results page is opened directly", () => {
    render(<ResultsHeading>3 guides match “vpn”</ResultsHeading>);
    expect(document.activeElement).toBe(document.body);
  });

  it("moves focus to the result count after a search is submitted", () => {
    markSearchSubmitted();
    render(<ResultsHeading>3 guides match “vpn”</ResultsHeading>);
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: "3 guides match “vpn”" }));
  });

  it("moves focus only once per submitted search", () => {
    markSearchSubmitted();
    const { unmount } = render(<ResultsHeading>First</ResultsHeading>);
    unmount();
    render(<ResultsHeading>Second</ResultsHeading>);
    expect(document.activeElement).toBe(document.body);
  });

  it("uses up a search for the query already shown, so a results link opened later keeps focus where it is", () => {
    const { rerender, unmount } = render(<ResultsHeading key="vpn">3 guides match “vpn”</ResultsHeading>);
    expect(document.activeElement).toBe(document.body);

    // Searching for "vpn" again renders the same heading again instead of mounting a new one.
    markSearchSubmitted();
    rerender(<ResultsHeading key="vpn">3 guides match “vpn”</ResultsHeading>);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "3 guides match “vpn”" }));
    unmount();

    // A results page opened from a link moments later.
    render(<ResultsHeading key="wifi">2 guides match “wifi”</ResultsHeading>);
    expect(document.activeElement).toBe(document.body);
  });

  it("ignores a search submitted long ago", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    markSearchSubmitted();
    vi.setSystemTime(Date.now() + 60_000);
    render(<ResultsHeading>Late</ResultsHeading>);
    expect(document.activeElement).toBe(document.body);
  });

  it("notes a submitted search from the form, but not an empty one", async () => {
    submitSearch.mockResolvedValue(undefined);
    render(<SearchFormElement><input name="q" aria-label="Search" defaultValue="  " /><button type="submit">Search</button></SearchFormElement>);
    const form = screen.getByRole("search");
    await act(async () => { fireEvent.submit(form); });
    const { unmount } = render(<ResultsHeading>Empty</ResultsHeading>);
    expect(document.activeElement).toBe(document.body);
    unmount();

    fireEvent.change(screen.getByRole("textbox", { name: "Search" }), { target: { value: "vpn" } });
    await act(async () => { fireEvent.submit(form); });
    render(<ResultsHeading>Found</ResultsHeading>);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Found" }));
  });
});
