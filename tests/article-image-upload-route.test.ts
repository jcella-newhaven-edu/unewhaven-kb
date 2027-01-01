import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminSession, getAdminSession, isAdminOrigin } from "@/lib/admin/auth";

// Typed as the real functions, so a session of the wrong shape fails the typecheck.
const mocks = vi.hoisted(() => ({
  getAdminSession: vi.fn<typeof getAdminSession>(),
  isAdminOrigin: vi.fn<typeof isAdminOrigin>(),
  withTransaction: vi.fn(),
}));

vi.mock("@/lib/admin/auth", () => ({ getAdminSession: mocks.getAdminSession, isAdminOrigin: mocks.isAdminOrigin }));
vi.mock("@/lib/admin/image-cleanup", () => ({ runImageMaintenance: vi.fn() }));
vi.mock("@/lib/postgres", () => ({ withTransaction: mocks.withTransaction }));
vi.mock("next/server", () => ({ after: vi.fn() }));

const { POST } = await import("@/app/api/admin/article-images/route");

function upload(bytes: Uint8Array<ArrayBuffer> = new Uint8Array([0x89, 0x50, 0x4e, 0x47])) {
  const form = new FormData();
  form.set("image", new File([bytes], "a.png", { type: "image/png" }));
  return new Request("https://kb.newhaven.edu/api/admin/article-images", { method: "POST", body: form });
}

const editor: AdminSession = { id: "editor", displayName: "Pat Editor", email: null, role: "editor" };

const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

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

  it("gives the size limit in MiB, as the image panel does", async () => {
    mocks.getAdminSession.mockResolvedValue(editor);
    const tooLarge = await POST(upload(new Uint8Array(5 * 1024 * 1024 + 1)));
    expect(tooLarge.status).toBe(400);
    expect(await tooLarge.json()).toEqual({ error: "Choose one image up to 5 MiB." });

    const request = new Request("https://kb.newhaven.edu/api/admin/article-images", {
      method: "POST",
      headers: { "Content-Length": String(6 * 1024 * 1024), "Content-Type": "multipart/form-data; boundary=x" },
      body: "--x--",
    });
    const refused = await POST(request);
    expect(refused.status).toBe(413);
    expect(await refused.json()).toEqual({ error: "Upload an image up to 5 MiB." });
    expect(mocks.withTransaction).not.toHaveBeenCalled();
  });

  it("refuses a file that starts like a PNG but can't be decoded, before storing anything", async () => {
    mocks.getAdminSession.mockResolvedValue(editor);
    const response = await POST(upload(new Uint8Array([...pngSignature, ...new Array(64).fill(7)])));
    expect(response.status).toBe(415);
    expect(await response.json()).toEqual({ error: "This image couldn't be read. Use a PNG, JPEG, GIF, or WebP image." });
    expect(mocks.withTransaction).not.toHaveBeenCalled();
  });

  it("tells the editor when an animation has too many pixels across its frames", async () => {
    mocks.getAdminSession.mockResolvedValue(editor);
    // Sixty 1000 × 1000 frames: small, but 60 megapixels in all.
    const one = await sharp({ create: { width: 1000, height: 1000, channels: 3, background: "#204060" } }).gif().toBuffer();
    const header = 13 + 3 * (2 << (one[10] & 7));
    const gif = Buffer.concat([one.subarray(0, header), ...Array.from({ length: 60 }, () => one.subarray(header, -1)), one.subarray(-1)]);
    const response = await POST(upload(new Uint8Array(gif)));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "This animation is too large. Use one up to 50 megapixels across all its frames, such as 100 frames at 800 × 600.",
    });
    expect(mocks.withTransaction).not.toHaveBeenCalled();
  });
});
