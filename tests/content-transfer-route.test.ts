import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getAdminSession: vi.fn(),
  isAdminOrigin: vi.fn(),
  exportContentTransfer: vi.fn(),
  planContentTransfer: vi.fn(),
  revalidateTag: vi.fn(),
}));

vi.mock("@/lib/admin/auth", () => ({ getAdminSession: mocks.getAdminSession, isAdminOrigin: mocks.isAdminOrigin }));
vi.mock("@/lib/admin/content-transfer-export", () => ({ exportContentTransfer: mocks.exportContentTransfer }));
vi.mock("@/lib/admin/content-transfer-import", () => ({ planContentTransfer: mocks.planContentTransfer }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: mocks.revalidateTag }));

const { GET, POST } = await import("@/app/api/admin/content-transfer/route");

function exportRequest(headers: Record<string, string>) {
  return new Request("https://kb.newhaven.edu/api/admin/content-transfer?scope=all", { headers });
}

beforeEach(() => {
  mocks.getAdminSession.mockReset().mockResolvedValue({ id: "1", displayName: "Pat", email: null, role: "admin" });
  mocks.isAdminOrigin.mockReset().mockReturnValue(true);
  mocks.exportContentTransfer.mockReset().mockResolvedValue({ json: "{}" });
  mocks.planContentTransfer.mockReset();
  mocks.revalidateTag.mockReset();
});

describe("content export GET", () => {
  it("serves the export page's fetch, a download link, and clients that send no fetch metadata", async () => {
    for (const headers of [
      { "sec-fetch-dest": "empty", "sec-fetch-mode": "cors", "sec-fetch-site": "same-origin" },
      { "sec-fetch-dest": "document", "sec-fetch-mode": "navigate", "sec-fetch-site": "same-origin" },
      { "sec-fetch-dest": "document", "sec-fetch-mode": "navigate", "sec-fetch-site": "none" },
      {},
    ] as Record<string, string>[]) {
      const response = await GET(exportRequest(headers));
      expect(response.status, JSON.stringify(headers)).toBe(200);
    }
    expect(mocks.exportContentTransfer).toHaveBeenCalledTimes(4);
    // The exporter's account, for the audit log.
    expect(mocks.exportContentTransfer).toHaveBeenCalledWith("all", "", "1");
  });

  it("refuses images and other embedded loads, and requests from other sites, before starting an export", async () => {
    for (const headers of [
      // An article image pointing at the export URL, viewed by a signed-in editor.
      { "sec-fetch-dest": "image", "sec-fetch-mode": "no-cors", "sec-fetch-site": "same-origin" },
      { "sec-fetch-dest": "script", "sec-fetch-site": "same-origin" },
      { "sec-fetch-dest": "iframe", "sec-fetch-site": "same-origin" },
      { "sec-fetch-dest": "empty", "sec-fetch-site": "same-site" },
      { "sec-fetch-dest": "document", "sec-fetch-site": "cross-site" },
    ] as Record<string, string>[]) {
      const response = await GET(exportRequest(headers));
      expect(response.status, JSON.stringify(headers)).toBe(403);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(await response.json()).toEqual({ error: "Download the export from the Import / Export page." });
    }
    expect(mocks.exportContentTransfer).not.toHaveBeenCalled();
    expect(mocks.getAdminSession).not.toHaveBeenCalled();
  });
});

describe("an expired session", () => {
  it("asks the export page to offer sign-in", async () => {
    mocks.getAdminSession.mockResolvedValue(null);
    const response = await GET(exportRequest({ "sec-fetch-dest": "empty", "sec-fetch-site": "same-origin" }));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Sign in with an administrator account to export content.", signInRequired: true });
    expect(mocks.exportContentTransfer).not.toHaveBeenCalled();
  });

  it("asks the import form to offer sign-in, but not for a request from another origin", async () => {
    const request = () => new Request("https://kb.newhaven.edu/api/admin/content-transfer?phase=preview&mode=skip", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    mocks.getAdminSession.mockResolvedValue(null);
    let response = await POST(request());
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Sign in with an administrator account to import content.", signInRequired: true });

    mocks.isAdminOrigin.mockReturnValue(false);
    response = await POST(request());
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Sign in with an administrator account to import content." });
    expect(mocks.planContentTransfer).not.toHaveBeenCalled();
  });
});

describe.each([["an editor", "editor"], ["a student worker", "student_worker"]] as const)("%s", (_name, role) => {
  beforeEach(() => {
    mocks.getAdminSession.mockResolvedValue({ id: "2", displayName: "Sam", email: null, role });
  });

  it("can't export content", async () => {
    const response = await GET(exportRequest({ "sec-fetch-dest": "empty", "sec-fetch-site": "same-origin" }));
    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    // No sign-in offer: signing in again doesn't change the role.
    expect(await response.json()).toEqual({ error: "Only administrators can export content." });
    expect(mocks.exportContentTransfer).not.toHaveBeenCalled();
  });

  it.each(["preview", "apply"])("can't %s an import", async (phase) => {
    const response = await POST(new Request(`https://kb.newhaven.edu/api/admin/content-transfer?phase=${phase}&mode=update`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-kb-transfer-preview": "0".repeat(64) },
      body: JSON.stringify({ format: "unewhaven-kb", version: 1, topics: [], articles: [] }),
    }));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Only administrators can import content." });
    expect(mocks.planContentTransfer).not.toHaveBeenCalled();
    expect(mocks.revalidateTag).not.toHaveBeenCalled();
  });
});

describe("content import POST", () => {
  const none = { created: 0, updated: 0, skipped: 0 };

  function applyRequest() {
    return new Request("https://kb.newhaven.edu/api/admin/content-transfer?phase=apply&mode=update", {
      method: "POST",
      headers: { "content-type": "application/json", "x-kb-transfer-preview": "0".repeat(64) },
      body: JSON.stringify({ format: "unewhaven-kb", version: 1, topics: [], articles: [] }),
    });
  }

  function summary(redirects: typeof none) {
    return {
      topics: none, articles: { ...none, skipped: 1 }, images: { created: 0, reused: 0 }, publishedArticles: 0, redirects,
      synonymGroups: none, gettingStartedGroups: none, templateText: { articles: 0, slugs: [] },
    };
  }

  it("refreshes cached pages when an import only adds or moves redirects", async () => {
    for (const redirects of [{ ...none, created: 1 }, { ...none, updated: 1 }]) {
      mocks.revalidateTag.mockReset();
      mocks.planContentTransfer.mockResolvedValueOnce({ summary: summary(redirects) });
      expect((await POST(applyRequest())).status).toBe(200);
      expect(mocks.revalidateTag).toHaveBeenCalledWith("articles", { expire: 0 });
    }
  });

  it("refreshes search's synonyms and the Getting started pages when an import changes them", async () => {
    mocks.planContentTransfer.mockResolvedValueOnce({ summary: { ...summary(none), synonymGroups: { ...none, created: 1 } } });
    expect((await POST(applyRequest())).status).toBe(200);
    expect(mocks.revalidateTag).toHaveBeenCalledWith("search-synonyms", { expire: 0 });
    expect(mocks.revalidateTag).not.toHaveBeenCalledWith("getting-started", { expire: 0 });

    mocks.revalidateTag.mockReset();
    mocks.planContentTransfer.mockResolvedValueOnce({ summary: { ...summary(none), gettingStartedGroups: { ...none, updated: 1 } } });
    expect((await POST(applyRequest())).status).toBe(200);
    expect(mocks.revalidateTag).toHaveBeenCalledWith("getting-started", { expire: 0 });
    expect(mocks.revalidateTag).toHaveBeenCalledWith("articles", { expire: 0 });
    expect(mocks.revalidateTag).not.toHaveBeenCalledWith("search-synonyms", { expire: 0 });
  });

  it("leaves the cache alone when an import changes nothing", async () => {
    mocks.planContentTransfer.mockResolvedValueOnce({ summary: summary({ ...none, skipped: 2 }) });
    expect((await POST(applyRequest())).status).toBe(200);
    expect(mocks.revalidateTag).not.toHaveBeenCalled();
  });
});
