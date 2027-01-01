// Every server action refuses a field sent more than once, as it refuses a bad value in that field,
// before it touches the database: each reads single fields through formField (lib/form-fields.ts).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { redirect } from "next/navigation";
import { submitSearch } from "@/app/search/actions";
import { updateSiteAlert, endSiteAlert, deleteSiteAlert } from "@/lib/admin/alert-actions";
import { createArticle, updateArticle } from "@/lib/admin/article-actions";
import { getAdminSession, readAdminSession } from "@/lib/admin/auth";
import { deleteGettingStartedGroup, updateGettingStartedGroup } from "@/lib/admin/getting-started-actions";
import { markArticleReviewed } from "@/lib/admin/review-actions";
import { returnReviewRequest, withdrawReviewRequest } from "@/lib/admin/review-request-actions";
import { createSynonymGroup, deleteSynonymGroup, updateSynonymGroup } from "@/lib/admin/synonym-actions";
import { createTopic, deleteTopic, updateTopic } from "@/lib/admin/topic-actions";
import { purgeArticle, restoreArticle } from "@/lib/admin/trash-actions";
import { searchArticles, searchGuides } from "@/lib/data/search";
import { recordSearchMiss } from "@/lib/data/search-insights";
import { queryRows, withTransaction } from "@/lib/postgres";

vi.mock("@/lib/admin/auth", () => ({ readAdminSession: vi.fn(), getAdminSession: vi.fn() }));
vi.mock("@/lib/admin/audit", () => ({ auditActor: vi.fn(), auditPersonName: vi.fn(), recordAudit: vi.fn() }));
vi.mock("@/lib/postgres", () => ({ queryRows: vi.fn(), withTransaction: vi.fn() }));
vi.mock("@/lib/log", () => ({ log: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`redirect ${to}`);
  }),
  unstable_rethrow: vi.fn(),
  RedirectType: { replace: "replace" },
}));
vi.mock("@/lib/data/search", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/data/search")>(),
  searchArticles: vi.fn(),
  searchGuides: vi.fn(),
}));
vi.mock("@/lib/data/search-insights", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/data/search-insights")>(),
  recordSearchMiss: vi.fn(),
}));

const admin = { id: "a", displayName: "Alex Admin", email: null, role: "admin" } as const;
const version = "2026-12-31T14:05:09.123456Z";
const alertId = "7f0c2a52-4d9b-4f39-8f5e-6f3bb0f0b0a1";

/** A form with each field once, or once for each value of an array. */
function form(fields: Record<string, string | string[]>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    for (const item of Array.isArray(value) ? value : [value]) data.append(name, item);
  }
  return data;
}

beforeEach(() => {
  vi.mocked(readAdminSession).mockReset().mockResolvedValue(admin);
  vi.mocked(getAdminSession).mockReset().mockResolvedValue(admin);
  vi.mocked(withTransaction).mockReset().mockRejectedValue(new Error("The database was reached."));
  vi.mocked(queryRows).mockReset().mockRejectedValue(new Error("The database was reached."));
  vi.mocked(redirect).mockClear();
});

describe("article actions", () => {
  const article = {
    title: "VPN setup", summary: "", topicSlug: "network", published: "false",
    body: JSON.stringify({ type: "doc", content: [{ type: "paragraph" }] }),
  };

  it("refuse a title sent twice", async () => {
    expect(await createArticle({}, form({ ...article, slug: "vpn-setup", title: ["VPN setup", "VPN"] })))
      .toMatchObject({ fieldErrors: { title: "Enter a title between 1 and 160 characters." } });
  });

  it("refuse an article address sent twice", async () => {
    expect(await updateArticle({}, form({ ...article, originalSlug: ["vpn-setup", "wifi"], updatedToken: version })))
      .toEqual({ error: "This article has an invalid URL." });
  });
});

describe("topic actions", () => {
  const stale = { error: "This topic changed or was removed. Reload the page before trying again." };

  it("refuse a title sent twice", async () => {
    expect(await createTopic({}, form({ slug: "network", title: ["Network", "Wi-Fi"], sortOrder: "1" })))
      .toMatchObject({ fieldErrors: { title: expect.any(String) } });
  });

  it.each([
    ["updateTopic", updateTopic],
    ["deleteTopic", deleteTopic],
  ] as const)("%s refuses a topic address sent twice", async (_name, action) => {
    expect(await action({}, form({ slug: ["network", "wifi"], updatedToken: "5", title: "Network", sortOrder: "1" })))
      .toEqual(stale);
  });
});

describe("service alert actions", () => {
  const stale = { error: "This alert changed or was removed. Reload the page before trying again." };

  it("refuse an alert or version sent twice", async () => {
    expect(await updateSiteAlert({}, form({ id: [alertId, alertId], updatedToken: "5" }))).toEqual(stale);
    expect(await updateSiteAlert({}, form({ id: alertId, updatedToken: ["5", "6"] }))).toEqual(stale);
    expect(await endSiteAlert({}, form({ id: [alertId, alertId] }))).toEqual(stale);
    expect(await deleteSiteAlert({}, form({ id: [alertId, alertId] }))).toEqual(stale);
  });
});

describe("getting started actions", () => {
  const stale = { error: "This group changed or was removed. Reload the page before trying again." };
  const group = { title: "Students", kind: "page", guideSlugs: "[]" };

  it("refuse a group or version sent twice", async () => {
    expect(await updateGettingStartedGroup({}, form({ ...group, id: ["3", "3"], updatedToken: "5" }))).toEqual(stale);
    expect(await updateGettingStartedGroup({}, form({ ...group, id: "3", updatedToken: ["5", "6"] }))).toEqual(stale);
    expect(await deleteGettingStartedGroup({}, form({ id: ["3", "4"] }))).toEqual(stale);
  });
});

describe("search synonym actions", () => {
  const stale = { error: "This synonym group changed or was removed. Reload the page before trying again." };

  it("refuse terms sent twice", async () => {
    expect(await createSynonymGroup({}, form({ terms: ["wifi, wireless", "vpn, anyconnect"] })))
      .toEqual({ fieldErrors: { terms: "Enter at least 2 different terms, separated by commas." } });
  });

  it("refuse a group or version sent twice", async () => {
    expect(await updateSynonymGroup({}, form({ id: ["1", "1"], updatedToken: "5", terms: "wifi, wireless" }))).toEqual(stale);
    expect(await updateSynonymGroup({}, form({ id: "1", updatedToken: ["5", "6"], terms: "wifi, wireless" }))).toEqual(stale);
    expect(await deleteSynonymGroup({}, form({ id: ["1", "2"] }))).toEqual(stale);
  });
});

describe("review and trash actions", () => {
  it.each([
    ["withdrawReviewRequest", withdrawReviewRequest],
    ["returnReviewRequest", returnReviewRequest],
  ] as const)("%s refuses an article address sent twice", async (_name, action) => {
    expect(await action({}, form({ slug: ["vpn-setup", "wifi"], requestToken: version, note: "Add the steps." })))
      .toEqual({ error: "This submission changed or was withdrawn. Reload the page before trying again." });
  });

  it.each([
    ["restoreArticle", restoreArticle],
    ["purgeArticle", purgeArticle],
  ] as const)("%s refuses an article address sent twice", async (_name, action) => {
    expect(await action({}, form({ slug: ["vpn-setup", "wifi"], deletedToken: version })))
      .toEqual({ error: "This article was restored, deleted or changed. Reload the page before trying again." });
  });

  it("Mark reviewed ignores the list's filters when they're sent twice, as when they're missing", async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ title: "VPN setup", reviewDueOn: null, trashed: false, current: true }] })
      .mockResolvedValueOnce({ rowCount: 1 });
    vi.mocked(withTransaction).mockImplementation(async (work) => work({ query } as never));
    await expect(markArticleReviewed({}, form({
      slug: "vpn-setup", updatedToken: version, reviewToken: "3", reviewDueOn: "2027-06-30",
      returnQuery: ["status=published", "status=draft"],
    }))).rejects.toThrow();
    expect(redirect).toHaveBeenCalledExactlyOnceWith("/admin?reviewed=1", "replace");
  });
});

describe("the search action", () => {
  beforeEach(() => {
    vi.mocked(searchArticles).mockReset().mockResolvedValue([]);
    vi.mocked(searchGuides).mockReset();
    vi.mocked(recordSearchMiss).mockReset();
  });

  it("treats a query sent twice as no search, and records no miss", async () => {
    await expect(submitSearch(form({ q: ["wifi", "vpn"] }))).rejects.toThrow("redirect /search");
    expect(redirect).toHaveBeenCalledExactlyOnceWith("/search");
    expect(recordSearchMiss).not.toHaveBeenCalled();
  });

  it("ignores an Audience filter sent twice", async () => {
    vi.mocked(searchArticles).mockResolvedValue([{}] as never);
    await expect(submitSearch(form({ q: "wifi", audience: ["students", "faculty-staff"] }))).rejects.toThrow();
    expect(redirect).toHaveBeenCalledExactlyOnceWith("/search?q=wifi");
  });
});
