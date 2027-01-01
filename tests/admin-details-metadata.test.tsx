import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAdminSession } from "@/lib/admin/auth";

// Each admin details page's tab title: its own when the record exists, and the not-found page's
// when it doesn't, so the tab and a screen reader name the "We couldn't find that page" page
// rightly. The loaders are mocked; a record id of "missing" finds nothing.

vi.mock("@/lib/admin/auth", () => ({ getAdminSession: vi.fn(), isAdminAuthConfigured: vi.fn() }));
vi.mock("next/server", () => ({ connection: vi.fn(async () => undefined) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/app/admin/version", () => ({ AdminVersion: () => null }));

const lookups = vi.hoisted(() => ({ calls: [] as string[] }));
const found = (id: string) => {
  lookups.calls.push(id);
  return id === "missing" ? null : { id };
};

vi.mock("@/lib/admin/users", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/admin/users")>(),
  getManagedUser: vi.fn(async (id: string) => found(id)),
}));
vi.mock("@/lib/data/site-alerts", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/data/site-alerts")>(),
  getManagedSiteAlert: vi.fn(async (id: string) => found(id)),
}));
vi.mock("@/lib/admin/getting-started", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/admin/getting-started")>(),
  getManagedGettingStartedGroup: vi.fn(async (id: string) => found(id)),
}));
vi.mock("@/lib/data/search-synonyms", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/data/search-synonyms")>(),
  getSynonymGroup: vi.fn(async (id: string) => found(id)),
}));
vi.mock("@/lib/admin/topics", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/admin/topics")>(),
  listManagedTopics: vi.fn(async () => {
    lookups.calls.push("topics");
    return [{ slug: "network" }];
  }),
}));
vi.mock("@/lib/admin/articles", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/admin/articles")>(),
  getAdminArticle: vi.fn(async (slug: string) => found(slug)),
}));

const pages = [
  ["a user", "users", await import("@/app/admin/users/[id]/page"), "User details"],
  ["a service alert", "alerts", await import("@/app/admin/alerts/[id]/page"), "Edit service alert"],
  ["a getting started group", "getting-started", await import("@/app/admin/getting-started/[id]/page"), "Edit getting started group"],
  ["a synonym group", "search-synonyms", await import("@/app/admin/search-synonyms/[id]/page"), "Edit synonym group"],
] as const;
const slugPages = [
  ["a topic", await import("@/app/admin/topics/[slug]/page"), "network"],
  ["an article", await import("@/app/admin/articles/[slug]/page"), "vpn-setup"],
] as const;

const admin = { id: "a", displayName: "Jordan Rivera", email: null, role: "admin" } as const;
const studentWorker = { ...admin, role: "student_worker" } as const;

beforeEach(() => {
  lookups.calls = [];
  vi.mocked(getAdminSession).mockResolvedValue(admin);
});

describe("an admin details page's tab title", () => {
  it.each(pages)("for %s is the page's own, or the not-found page's when it doesn't exist", async (_name, _section, page, title) => {
    expect(await page.generateMetadata({ params: Promise.resolve({ id: "1" }) })).toEqual({ title });
    expect(await page.generateMetadata({ params: Promise.resolve({ id: "missing" }) })).toEqual({ title: "Page not found" });
  });

  it.each(slugPages)("for %s keeps the admin area's title, or is the not-found page's when it doesn't exist", async (_name, page, slug) => {
    expect(await page.generateMetadata({ params: Promise.resolve({ slug }) })).toEqual({});
    expect(await page.generateMetadata({ params: Promise.resolve({ slug: "missing" }) })).toEqual({ title: "Page not found" });
  });

  it("looks nothing up for a role the page sends away", async () => {
    vi.mocked(getAdminSession).mockResolvedValue(studentWorker);
    for (const [, , page, title] of pages) {
      expect(await page.generateMetadata({ params: Promise.resolve({ id: "missing" }) })).toEqual({ title });
    }
    expect(await slugPages[0][1].generateMetadata({ params: Promise.resolve({ slug: "missing" }) })).toEqual({});
    expect(lookups.calls).toEqual([]);
  });
});
