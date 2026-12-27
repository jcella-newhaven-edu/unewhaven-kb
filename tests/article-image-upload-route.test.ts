import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getAdminSession: vi.fn(),
  isAdminOrigin: vi.fn(),
  withTransaction: vi.fn(),
}));

vi.mock("@/lib/admin/auth", () => ({ getAdminSession: mocks.getAdminSession, isAdminOrigin: mocks.isAdminOrigin }));
vi.mock("@/lib/admin/image-cleanup", () => ({ removeOrphanedImages: vi.fn() }));
vi.mock("@/lib/postgres", () => ({ withTransaction: mocks.withTransaction }));
vi.mock("next/server", () => ({ after: vi.fn() }));

const { POST } = await import("@/app/api/admin/article-images/route");

function upload() {
  const form = new FormData();
  form.set("image", new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "a.png", { type: "image/png" }));
  return new Request("https://kb.newhaven.edu/api/admin/article-images", { method: "POST", body: form });
}

beforeEach(() => {
  mocks.getAdminSession.mockReset().mockResolvedValue(null);
  mocks.isAdminOrigin.mockReset().mockReturnValue(true);
  mocks.withTransaction.mockReset();
});

describe("article image upload", () => {
  it("asks the editor to offer sign-in when the session expired", async () => {
    const response = await POST(upload());
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Sign in with an editorial account to upload images.", signInRequired: true });
    expect(mocks.withTransaction).not.toHaveBeenCalled();
  });

  it("doesn't offer sign-in for a request from another origin", async () => {
    mocks.isAdminOrigin.mockReturnValue(false);
    const response = await POST(upload());
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Sign in with an editorial account to upload images." });
    expect(mocks.getAdminSession).not.toHaveBeenCalled();
  });
});
