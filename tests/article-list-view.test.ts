import { describe, expect, it } from "vitest";
import { articleSortValues, emptyArticleList, isPlainVisit, myReviewCount, opensOnMyReviews, type SortableArticle } from "@/lib/admin/article-list";
import { compareSortValues } from "@/app/admin/table-sort";
import type { AdminArticleSummary } from "@/lib/admin/articles";

const articles = [
  { ownerId: "pat", reviewDue: true },
  { ownerId: "pat", reviewDue: false },
  { ownerId: "alex", reviewDue: true },
  { ownerId: null, reviewDue: true },
  { ownerId: "pat", reviewDue: true },
];

describe("My reviews", () => {
  it("counts only the account's own articles that are due or overdue", () => {
    expect(myReviewCount(articles, "pat")).toBe(2);
    expect(myReviewCount(articles, "alex")).toBe(1);
    expect(myReviewCount(articles, "sam")).toBe(0);
  });

  it("treats an address with only notices as a plain visit, and any filter or sort as not", () => {
    expect(isPlainVisit({})).toBe(true);
    for (const name of ["status", "q", "review", "owner", "audience", "sort", "dir"] as const) {
      expect(isPlainVisit({ [name]: "" }), name).toBe(false);
    }
    expect(isPlainVisit({ owner: "all" })).toBe(false);
    // ?reviewed=1 and ?trashed=1 are notices, which the page takes out of the address.
    expect(isPlainVisit({ reviewed: "1", trashed: "1" } as Parameters<typeof isPlainVisit>[0])).toBe(true);
  });

  it("opens a plain visit on My reviews for an editor or administrator with reviews due", () => {
    expect(opensOnMyReviews({ query: {}, role: "editor", count: 1 })).toBe(true);
    expect(opensOnMyReviews({ query: {}, role: "admin", count: 3 })).toBe(true);
    expect(opensOnMyReviews({ query: {}, role: "editor", count: 0 })).toBe(false);
    expect(opensOnMyReviews({ query: { owner: "all" }, role: "editor", count: 1 })).toBe(false);
    expect(opensOnMyReviews({ query: { status: "draft" }, role: "admin", count: 1 })).toBe(false);
  });

  it("never opens on My reviews for a student worker, who can't own reviews", () => {
    expect(opensOnMyReviews({ query: {}, role: "student_worker", count: 2 })).toBe(false);
  });
});

describe("the Last reviewed sort", () => {
  const reviewed = (slug: string, at: string | null) => ({
    slug,
    lastReviewedAt: at ? new Date(at) : null,
  }) as AdminArticleSummary;
  const list = [
    reviewed("recent", "2026-12-20T15:00:00Z"),
    reviewed("never", null),
    reviewed("old", "2025-03-01T15:00:00Z"),
    reviewed("middle", "2026-06-10T15:00:00Z"),
    reviewed("never-too", null),
  ];
  const sorted = (direction: "asc" | "desc") => [...list].sort((left, right) => compareSortValues(
    articleSortValues.reviewed(left), articleSortValues.reviewed(right), direction,
  )).map(({ slug }) => slug);

  it("puts articles never reviewed first, then the longest since review, when sorted oldest first", () => {
    expect(sorted("asc")).toEqual(["never", "never-too", "old", "middle", "recent"]);
  });

  it("puts the most recently reviewed first and the never reviewed last the other way", () => {
    expect(sorted("desc")).toEqual(["recent", "middle", "old", "never", "never-too"]);
  });
});

describe("the Views sort", () => {
  const viewed = (slug: string, total: number | null) => ({
    slug,
    views: total === null ? null : { total, recent: 0 },
  }) as SortableArticle;
  const list = [viewed("some", 40), viewed("unknown", null), viewed("none", 0), viewed("many", 900)];
  const sorted = (direction: "asc" | "desc") => [...list].sort((left, right) => compareSortValues(
    articleSortValues.views(left), articleSortValues.views(right), direction,
  )).map(({ slug }) => slug);

  it("orders by views in the last 30 days, with counts that couldn't be loaded last either way", () => {
    expect(sorted("desc")).toEqual(["many", "some", "none", "unknown"]);
    expect(sorted("asc")).toEqual(["none", "some", "many", "unknown"]);
  });
});

describe("emptyArticleList", () => {
  const base = { status: "all", search: "", sort: { key: "updated", direction: "desc" }, reviewDue: false, owner: "all", audience: "all" } as const;
  const href = (next: object) => `/admin?${new URLSearchParams(Object.entries(next).map(([key, value]) => [key, String(value)]))}`;
  const empty = (filters: Partial<typeof base> | Record<string, unknown>, myReviews = false) =>
    emptyArticleList({ filters: { ...base, ...filters } as Parameters<typeof emptyArticleList>[0]["filters"], myReviews, href });

  it("names what each status tab would have shown", () => {
    expect(["all", "draft", "published", "working", "review"].map((status) => empty({ status }).message)).toEqual([
      "No articles yet.", "No drafts.", "No published articles.", "No working drafts.", "No changes are awaiting review.",
    ]);
    expect(empty({ status: "draft" }).actions).toEqual([]);
  });

  it("blames the search first, then My reviews, Due for review, the owner and the audience, with a way out of each", () => {
    expect(empty({ search: "vpn", owner: "pat" })).toEqual({ message: "No articles match this search.", actions: [{ label: "Clear search", href: "/admin?search=" }] });
    expect(empty({ owner: "pat", reviewDue: true }, true).message).toBe("None of your articles are due for review.");
    expect(empty({ owner: "pat", reviewDue: true, status: "draft" }, true).actions.map(({ label }) => label)).toEqual(["Show all statuses", "Show all articles"]);
    expect(empty({ reviewDue: true, audience: "students" }).message).toBe("No matching articles are due for review.");
    expect(empty({ owner: "pat", audience: "students" })).toEqual({ message: "No articles match this owner filter.", actions: [{ label: "Clear owner filter", href: "/admin?owner=all" }] });
    expect(empty({ audience: "students" })).toEqual({ message: "No articles have this audience.", actions: [{ label: "Clear audience filter", href: "/admin?audience=all" }] });
  });

  it("doesn't say none of your articles are due when the audience filter hides them, and offers a way out of each filter", () => {
    expect(empty({ owner: "pat", reviewDue: true, audience: "students" }, true)).toEqual({
      message: "None of your articles due for review have this audience.",
      actions: [
        { label: "Clear audience filter", href: "/admin?audience=all" },
        { label: "Show all articles", href: "/admin?status=all&owner=all&reviewDue=false&audience=all" },
      ],
    });
    const both = empty({ owner: "pat", reviewDue: true, audience: "students", status: "draft" }, true);
    expect(both.message).toBe("None of your articles due for review match this status and audience.");
    expect(both.actions.map(({ label }) => label)).toEqual(["Show all statuses", "Clear audience filter", "Show all articles"]);
  });
});
