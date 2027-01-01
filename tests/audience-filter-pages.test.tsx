import type { ReactElement } from "react";
import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AllGuidesPage from "@/app/articles/page";
import { submitSearch } from "@/app/search/actions";
import { getAllArticles, type ArticleSummary } from "@/lib/data/articles";
import { searchArticles, searchGuides } from "@/lib/data/search";
import { recordSearchMiss } from "@/lib/data/search-insights";
import { throttledLog } from "@/lib/throttled-log";
import { axeViolations } from "./axe";

const REDIRECT = vi.hoisted(() => new Error("NEXT_REDIRECT (test)"));
const redirect = vi.hoisted(() => vi.fn((location: string) => {
  void location;
  throw REDIRECT;
}));
vi.mock("next/navigation", async (importOriginal) => ({ ...await importOriginal<typeof import("next/navigation")>(), redirect }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "192.0.2.1" }) }));
vi.mock("next/server", () => ({ connection: vi.fn(async () => undefined) }));
vi.mock("@/lib/data/articles", () => ({ getAllArticles: vi.fn() }));
vi.mock("@/lib/data/search", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/data/search")>(),
  searchArticles: vi.fn(),
  searchGuides: vi.fn(),
}));
vi.mock("@/lib/data/search-insights", () => ({ recordSearchMiss: vi.fn(), searchMissLabel: (raw: string) => raw.trim() || null }));
vi.mock("@/lib/throttled-log", () => ({ throttledLog: vi.fn() }));

const updated = new Date("2026-12-01T00:00:00Z");
const guides: ArticleSummary[] = [
  { slug: "wifi", title: "Connect to Wi-Fi", summary: "", topicSlug: "network", topicSlugs: ["network"], updated, audience: "everyone" },
  { slug: "canvas", title: "Submit an assignment", summary: "", topicSlug: "courses", topicSlugs: ["courses"], updated, audience: "students" },
  { slug: "grades", title: "Post final grades", summary: "", topicSlug: "courses", topicSlugs: ["courses"], updated, audience: "faculty_staff" },
];

beforeEach(() => {
  redirect.mockClear();
  vi.mocked(getAllArticles).mockReset().mockResolvedValue(guides);
  vi.mocked(searchArticles).mockReset().mockResolvedValue([]);
  vi.mocked(searchGuides).mockReset().mockResolvedValue({ results: [], inferredAudience: null, taggedLeftOut: false, otherLeftOut: false });
  vi.mocked(recordSearchMiss).mockReset();
  vi.mocked(throttledLog).mockReset();
});

type Child = ReactElement<object, (props: object) => Promise<ReactElement>>;

/** Renders app/articles/page.tsx, awaiting its two async parts inside Suspense. */
async function renderAllGuides(searchParams: Record<string, string | string[]> = {}) {
  const page = AllGuidesPage({ params: Promise.resolve({}), searchParams: Promise.resolve(searchParams) }) as ReactElement<{ children: ReactElement[] }>;
  const children = page.props.children.map((child) => {
    const inner = typeof child === "object" && child !== null ? (child.props as { children?: Child }).children : undefined;
    return typeof inner === "object" && inner !== null && typeof inner.type === "function" ? inner : null;
  });
  const parts = await Promise.all(children.map((child) => child ? child.type(child.props) : null));
  return render(<main>{page.props.children.map((child, index) => parts[index] ?? child)}</main>);
}

const guideLinks = () => screen.getAllByRole("link")
  .filter((link) => link.getAttribute("href")?.startsWith("/articles/"))
  .map((link) => link.textContent?.replace(/\s+/g, " ").trim());

describe("the All guides page's Audience filter", () => {
  it("is a GET form for /articles with a labelled select and a button, so the narrowed list has an address to share", async () => {
    const { container } = await renderAllGuides();
    const form = screen.getByRole("form", { name: "Filter guides" }) as HTMLFormElement;
    expect(form.getAttribute("method")).toBe("get");
    expect(form.getAttribute("action")).toBe("/articles");
    const select = within(form).getByRole("combobox", { name: "Audience" }) as HTMLSelectElement;
    expect(select.name).toBe("audience");
    expect(select.value).toBe("all");
    expect(within(form).getByRole("button", { name: "Show guides" })).toHaveProperty("type", "submit");
    expect(guideLinks()).toEqual(["Connect to Wi-Fi", "Post final grades, For faculty and staff", "Submit an assignment, For students"]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows guides for everyone and students for Students, hiding only those for faculty and staff", async () => {
    await renderAllGuides({ audience: "students" });
    expect(guideLinks()).toEqual(["Connect to Wi-Fi", "Submit an assignment, For students"]);
    expect((screen.getByRole("combobox", { name: "Audience" }) as HTMLSelectElement).value).toBe("students");
    expect(screen.getByText(/^2 guides for students, including guides for everyone\./)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Show all guides" }).getAttribute("href")).toBe("/articles");
    // 44px to tap on phones and on touch screens of any width, such as a tablet.
    for (const link of [screen.getByRole("link", { name: "Show all guides" })]) {
      expect(link.className.split(" ")).toEqual(expect.arrayContaining(["touch:inline-flex", "touch:min-h-11", "touch:items-center"]));
    }
    // The cached list is read once and narrowed in memory.
    expect(getAllArticles).toHaveBeenCalledTimes(1);
  });

  it("and the other way round for Faculty and staff", async () => {
    await renderAllGuides({ audience: "faculty-staff" });
    expect(guideLinks()).toEqual(["Connect to Wi-Fi", "Post final grades, For faculty and staff"]);
  });

  it("says when a filter leaves nothing, and ignores a value it doesn't know", async () => {
    vi.mocked(getAllArticles).mockResolvedValue([guides[1]]);
    await renderAllGuides({ audience: "faculty-staff" });
    expect(screen.getByText("No guides for this audience yet.")).toBeTruthy();

    document.body.innerHTML = "";
    vi.mocked(getAllArticles).mockResolvedValue(guides);
    await renderAllGuides({ audience: "everyone" });
    expect(guideLinks()).toHaveLength(3);
    expect(screen.queryByRole("link", { name: "Show all guides" })).toBeNull();
  });
});

describe("submitting a search", () => {
  const submit = async (fields: Record<string, string>) => {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.set(name, value);
    await expect(submitSearch(form)).rejects.toBe(REDIRECT);
    return redirect.mock.lastCall?.[0];
  };

  it("keeps the Audience filter in the results address, leaving out All", async () => {
    expect(await submit({ q: " wifi ", audience: "students" })).toBe("/search?q=wifi&audience=students");
    expect(await submit({ q: "wifi", audience: "faculty-staff" })).toBe("/search?q=wifi&audience=faculty-staff");
    expect(await submit({ q: "wifi", audience: "all" })).toBe("/search?q=wifi");
    expect(await submit({ q: "wifi", audience: "staff" })).toBe("/search?q=wifi");
    expect(await submit({ q: "wifi" })).toBe("/search?q=wifi");
    expect(await submit({ q: "  ", audience: "students" })).toBe("/search?audience=students");
  });

  it("records a miss only when no guide matches at all, whatever the filter", async () => {
    await submit({ q: "grades", audience: "students" });
    // Whether any guide matches needs only one.
    expect(searchArticles).toHaveBeenCalledExactlyOnceWith("grades", 1);
    expect(recordSearchMiss).toHaveBeenCalledTimes(1);
    vi.mocked(searchArticles).mockResolvedValue([
      { slug: "grades", title: "Post final grades", summary: "", topicSlug: "courses", topicTitle: "Courses", topicIcon: "book-open", audience: "faculty_staff" },
    ]);
    await submit({ q: "grades", audience: "students" });
    expect(recordSearchMiss).toHaveBeenCalledTimes(1);
  });

  it("still goes to the results when a miss can't be recorded, and logs that without the query", async () => {
    vi.mocked(recordSearchMiss).mockRejectedValue(new Error("relation \"search_no_result_daily\" does not exist"));
    expect(await submit({ q: "zebra" })).toBe("/search?q=zebra");
    expect(throttledLog).toHaveBeenCalledExactlyOnceWith("error", "Search miss could not be recorded.", { error: expect.any(Error) });
    expect(JSON.stringify(vi.mocked(throttledLog).mock.calls)).not.toContain("zebra");

    // A check that fails is logged the same way.
    vi.mocked(throttledLog).mockClear();
    vi.mocked(searchArticles).mockRejectedValue(new Error("connection terminated"));
    expect(await submit({ q: "zebra" })).toBe("/search?q=zebra");
    expect(throttledLog).toHaveBeenCalledTimes(1);
  });

  it("starts a new search in every topic and never lets a topic decide a miss", async () => {
    // The form sends no topic; one sent anyway is left out of the address and of the miss check.
    expect(await submit({ q: "zebra", topic: "network" })).toBe("/search?q=zebra");
    expect(searchArticles).toHaveBeenCalledWith("zebra", expect.any(Number));
    expect(vi.mocked(searchArticles).mock.calls.every((call) => call.length === 2)).toBe(true);
    expect(recordSearchMiss).toHaveBeenCalledTimes(1);
  });

  it("leaves the address without an audience when the form sends All, so the words may pick one", async () => {
    expect(await submit({ q: "student vpn", audience: "all" })).toBe("/search?q=student+vpn");
    expect(await submit({ q: "student vpn", audience: "faculty-staff" })).toBe("/search?q=student+vpn&audience=faculty-staff");
  });

  it("records a miss for a search that picks an audience only when neither search finds anything", async () => {
    const guide = { slug: "borrow", title: "Borrow a laptop", summary: "", topicSlug: "it", topicTitle: "IT", topicIcon: "book-open", audience: "students" as const };
    // A bare "student" lists the guides tagged for students even though no guide says "student".
    vi.mocked(searchGuides).mockResolvedValue({ results: [guide], inferredAudience: "students", taggedLeftOut: false, otherLeftOut: false });
    await submit({ q: "student" });
    expect(searchArticles).toHaveBeenCalledWith("student", expect.any(Number));
    expect(searchGuides).toHaveBeenCalledWith("student", 1);
    expect(recordSearchMiss).not.toHaveBeenCalled();

    vi.mocked(searchGuides).mockResolvedValue({ results: [], inferredAudience: "students", taggedLeftOut: false, otherLeftOut: false });
    await submit({ q: "student zebra" });
    expect(recordSearchMiss).toHaveBeenCalledExactlyOnceWith("student zebra", "192.0.2.1");

    // The plain search finding a guide, such as one only for faculty and staff, is never a miss.
    vi.mocked(recordSearchMiss).mockClear();
    vi.mocked(searchGuides).mockClear();
    vi.mocked(searchArticles).mockResolvedValue([{ ...guide, audience: "faculty_staff" }]);
    await submit({ q: "student grades" });
    expect(searchGuides).not.toHaveBeenCalled();
    expect(recordSearchMiss).not.toHaveBeenCalled();
  });

  it("checks only the plain search when the words pick no audience or a filter is chosen", async () => {
    await submit({ q: "zebra" });
    await submit({ q: "student zebra", audience: "students" });
    expect(searchGuides).not.toHaveBeenCalled();
    expect(recordSearchMiss).toHaveBeenCalledTimes(2);
  });
});
