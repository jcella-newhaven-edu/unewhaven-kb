// Image bytes in the image store (a directory of files) and their article_images rows, run against
// PostgreSQL: uploads, serving, moving images uploaded before 0.7.0, cleanup, and content transfer.
import { createHash } from "node:crypto";
import { readdir, rm, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { JSONContent } from "@tiptap/core";
import { Client, Pool } from "pg";
import sharp from "sharp";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as upload } from "@/app/api/admin/article-images/route";
import { GET as serve } from "@/app/api/article-images/[id]/route";
import { getAdminSession, type AdminSession } from "@/lib/admin/auth";
import { exportContentTransfer } from "@/lib/admin/content-transfer-export";
import { parseContentTransfer } from "@/lib/admin/content-transfer-format";
import { planContentTransfer } from "@/lib/admin/content-transfer-import";
import { removeOrphanedImages, runImageMaintenance } from "@/lib/admin/image-cleanup";
import {
  legacyImagesRemain,
  moveLegacyImagesToStore,
  removeImageFiles,
  sweepOrphanedImageFiles,
} from "@/lib/admin/image-storage";
import { articleImageDirectory, articleImageStore, LocalArticleImageStore } from "@/lib/article-image-store";
import { queryRows } from "@/lib/postgres";
import { resetThrottledLogs } from "@/lib/throttled-log";
import { createArticle, createEditor, createTopic, uniqueSlug } from "./fixtures";

vi.mock("@/lib/admin/auth", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/admin/auth")>(),
  getAdminSession: vi.fn(),
  isAdminOrigin: vi.fn(() => true),
}));
vi.mock("next/server", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/server")>(),
  after: vi.fn(),
}));

type ImageRow = { content: Buffer | null; byteSize: number; sha256: Buffer; width: number | null; height: number | null };

const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest();
const twoDaysAgo = () => new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);

async function signIn() {
  const id = await createEditor("Image Editor");
  const session: AdminSession = { id, displayName: "Image Editor", email: null, role: "editor" };
  vi.mocked(getAdminSession).mockResolvedValue(session);
  return id;
}

function signOut() {
  vi.mocked(getAdminSession).mockResolvedValue(null);
}

/** A photo as a phone takes it: softly noisy pixels, the camera's EXIF and the GPS position. */
async function phonePhoto(width = 3000, height = 2000) {
  const noise = await sharp({ create: { width, height, channels: 3, background: "#808080", noise: { type: "gaussian", mean: 128, sigma: 40 } } })
    .png().toBuffer();
  return sharp(noise)
    .blur(1.5)
    .jpeg({ quality: 95 })
    .withExif({
      IFD0: { Make: "Example Phone" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "41/1 17/1 30/1", GPSLongitudeRef: "W", GPSLongitude: "72/1 57/1 0/1" },
    })
    .toBuffer();
}

async function uploadImage(bytes: Buffer, name = "photo.jpg") {
  const form = new FormData();
  form.set("image", new File([new Uint8Array(bytes)], name));
  return upload(new Request("https://kb.newhaven.edu/api/admin/article-images", { method: "POST", body: form }));
}

async function uploaded(bytes: Buffer) {
  const response = await uploadImage(bytes);
  expect(response.status).toBe(201);
  const { src } = await response.json() as { src: string };
  return src.slice("/api/article-images/".length);
}

function get(id: string, headers: Record<string, string> = {}) {
  return serve(new Request(`https://kb.newhaven.edu/api/article-images/${id}`, { headers }), { params: Promise.resolve({ id }) });
}

async function imageRow(id: string) {
  const [row] = await queryRows<ImageRow>(
    `SELECT content, byte_size AS "byteSize", sha256, width, height FROM article_images WHERE id = $1`,
    [id],
  );
  return row;
}

/** An image uploaded before 0.7.0, as migration 018 leaves it: bytes in the row, size and checksum filled in. */
async function legacyImage(bytes: Buffer, age = "0 hours") {
  const [{ id }] = await queryRows<{ id: string }>(
    `INSERT INTO article_images (content_type, content, byte_size, sha256, created_at)
     VALUES ('image/jpeg', $1::bytea, octet_length($1::bytea), sha256($1::bytea), statement_timestamp() - $2::interval) RETURNING id::text`,
    [bytes, age],
  );
  return id;
}

/** A file in the store and its row, as an upload leaves them. */
async function storedImage(bytes: Buffer, age = "0 hours") {
  const [{ id }] = await queryRows<{ id: string }>(
    `INSERT INTO article_images (content_type, byte_size, sha256, created_at)
     VALUES ('image/png', $1, $2, statement_timestamp() - $3::interval) RETURNING id::text`,
    [bytes.length, sha256(bytes), age],
  );
  await articleImageStore().put(id, bytes, "image/png");
  return id;
}

function filePath(id: string) {
  return join(articleImageDirectory(), id.slice(0, 2), id);
}

async function ageFile(id: string) {
  await utimes(filePath(id), twoDaysAgo(), twoDaysAgo());
}

function withImages(...ids: string[]): JSONContent {
  return {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "Steps" }] },
      ...ids.map((id) => ({ type: "image", attrs: { src: `/api/article-images/${id}`, alt: "Screenshot" } })),
    ],
  };
}

async function storedFiles() {
  const files: string[] = [];
  for await (const { id } of articleImageStore().list()) files.push(id);
  return files;
}

beforeEach(async () => {
  // Cleanup and the sweep act on the whole table and directory, so each test starts with neither.
  await queryRows("TRUNCATE article_images");
  await rm(articleImageDirectory(), { recursive: true, force: true });
  signOut();
  resetThrottledLogs();
});

afterEach(() => {
  vi.restoreAllMocks();
});

// This file's image directory goes when the file ends, so rows for its files would point at
// nothing. Without them, other files' all-content exports find the images missing and fill them in.
afterAll(async () => {
  await queryRows("TRUNCATE article_images");
});

describe("uploading an image", () => {
  it("stores a smaller file without its EXIF or GPS data, and records its size, checksum and dimensions", async () => {
    await signIn();
    const photo = await phonePhoto();
    const id = await uploaded(photo);

    const row = await imageRow(id);
    const file = await articleImageStore().read(id);
    expect(file).not.toBeNull();
    expect(row).toEqual({ content: null, byteSize: file!.length, sha256: sha256(file!), width: 1600, height: 1067 });
    expect(file!.length).toBeLessThan(photo.length / 2);
    const metadata = await sharp(file!).metadata();
    expect(metadata.exif).toBeUndefined();
    expect(file!.toString("latin1")).not.toContain("Example Phone");
  });

  it("refuses a file that isn't a readable image and stores nothing", async () => {
    await signIn();
    const fake = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("<html>not a photo</html>")]);
    const response = await uploadImage(fake, "fake.jpg");
    expect(response.status).toBe(415);
    expect(await response.json()).toEqual({ error: "This image couldn't be read. Use a PNG, JPEG, GIF, or WebP image." });
    expect(await queryRows("SELECT 1 FROM article_images")).toEqual([]);
    expect(await storedFiles()).toEqual([]);
  });

  it("refuses an image over 50 megapixels with a message saying so", async () => {
    await signIn();
    const huge = await sharp({ create: { width: 10_000, height: 5_001, channels: 3, background: "#000000" } }).png().toBuffer();
    const response = await uploadImage(huge, "huge.png");
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "This image has too many pixels. Use one up to 50 megapixels, such as 8000 × 6000." });
    expect(await storedFiles()).toEqual([]);
  });
});

describe("serving an image from the store", () => {
  it("serves a draft image to editors only, and a published one to everyone with its ETag", async () => {
    await signIn();
    const id = await uploaded(await phonePhoto(800, 600));
    const file = await articleImageStore().read(id);

    const draft = await get(id);
    expect(draft.status).toBe(200);
    expect(draft.headers.get("cache-control")).toBe("private, no-store");
    expect(draft.headers.get("content-type")).toBe("image/jpeg");
    expect(Buffer.from(await draft.arrayBuffer()).equals(file!)).toBe(true);
    signOut();
    expect((await get(id)).status).toBe(404);

    await createArticle({ published: true, body: withImages(id) });
    const published = await get(id);
    expect(published.status).toBe(200);
    expect(published.headers.get("cache-control")).toBe("public, no-cache");
    expect(published.headers.get("etag")).toBe(`"${id}"`);
    expect(published.headers.get("x-content-type-options")).toBe("nosniff");
    expect(Buffer.from(await published.arrayBuffer()).equals(file!)).toBe(true);
    expect((await get(id, { "If-None-Match": `"${id}"` })).status).toBe(304);
  });

  it("answers 404 and logs an error when a row's file is missing", async () => {
    await signIn();
    const id = await uploaded(await phonePhoto(400, 300));
    await rm(filePath(id));
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = await get(id);
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(logged).toHaveBeenCalledTimes(1);
    expect(JSON.parse(logged.mock.calls[0][0] as string)).toMatchObject({
      level: "error",
      message: "An article image's file is missing from the image store.",
      id,
    });
  });
});

describe("images uploaded before 0.7.0", () => {
  it("are served from the database, then moved to the store byte for byte, and served the same", async () => {
    const original = await phonePhoto(640, 480);
    const id = await legacyImage(original);
    await createArticle({ published: true, body: withImages(id) });
    expect(await legacyImagesRemain()).toBe(true);
    expect(Buffer.from(await (await get(id)).arrayBuffer()).equals(original)).toBe(true);

    expect(await moveLegacyImagesToStore()).toBe(1);
    expect(await legacyImagesRemain()).toBe(false);
    // Not compressed again: browsers keep an image by its id, so its bytes must never change.
    const file = await articleImageStore().read(id);
    expect(file!.equals(original)).toBe(true);
    expect(await imageRow(id)).toEqual({ content: null, byteSize: original.length, sha256: sha256(original), width: 640, height: 480 });
    const served = await get(id);
    expect(served.headers.get("etag")).toBe(`"${id}"`);
    expect(Buffer.from(await served.arrayBuffer()).equals(original)).toBe(true);

    expect(await moveLegacyImagesToStore()).toBe(0);
  });

  it("are moved at startup, which logs one line saying where images are and that the move is done", async () => {
    const original = await phonePhoto(320, 240);
    const id = await legacyImage(original);
    const logged = vi.spyOn(console, "log").mockImplementation(() => undefined);

    await runImageMaintenance({ startup: true });
    expect((await articleImageStore().read(id))!.equals(original)).toBe(true);
    const lines = logged.mock.calls.map(([line]) => JSON.parse(line as string) as Record<string, unknown>);
    expect(lines).toEqual([expect.objectContaining({
      level: "info",
      message: "Checked the article image store.",
      directory: articleImageDirectory(),
      writable: true,
      moved: 1,
      movingDone: true,
      removedImages: 0,
      removedFiles: 0,
    })]);
  });

  it("are moved in batches until none remain", async () => {
    const bytes = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#ff0000" } }).jpeg().toBuffer();
    const ids = [];
    for (let n = 0; n < 45; n += 1) ids.push(await legacyImage(bytes));
    expect(await moveLegacyImagesToStore()).toBe(45);
    expect((await storedFiles()).sort()).toEqual(ids.sort());
    expect(await legacyImagesRemain()).toBe(false);
  });
});

describe("removing image files", () => {
  it("removes an unused image's file after its row is deleted", async () => {
    const bytes = Buffer.from("png");
    const orphan = await storedImage(bytes, "25 hours");
    const kept = await storedImage(bytes, "1 hour");
    expect(await removeOrphanedImages()).toBe(1);
    expect(await articleImageStore().read(orphan)).toBeNull();
    expect(await articleImageStore().read(kept)).not.toBeNull();
  });

  it("keeps a file whose row's deletion rolled back", async () => {
    const id = await storedImage(Buffer.from("png"));
    const deleter = new Client({ connectionString: process.env.DATABASE_URL });
    await deleter.connect();
    try {
      await deleter.query("BEGIN");
      await deleter.query("DELETE FROM article_images WHERE id = $1", [id]);
      // Waits for the delete's transaction, then finds the row back.
      const removal = removeImageFiles([id]);
      await new Promise((resolve) => setTimeout(resolve, 200));
      await deleter.query("ROLLBACK");
      expect(await removal).toBe(0);
    } finally {
      await deleter.query("ROLLBACK").catch(() => {});
      await deleter.end();
    }
    expect(await articleImageStore().read(id)).not.toBeNull();
  });

  it("gives way to a content import's table lock", async () => {
    const orphan = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
    await articleImageStore().put(orphan, Buffer.from("x"), "image/png");
    const importer = new Client({ connectionString: process.env.DATABASE_URL });
    await importer.connect();
    try {
      await importer.query("BEGIN");
      await importer.query("LOCK TABLE article_images IN SHARE ROW EXCLUSIVE MODE");
      await expect(removeImageFiles([orphan])).rejects.toMatchObject({ code: "55P03" });
    } finally {
      await importer.query("ROLLBACK").catch(() => {});
      await importer.end();
    }
    expect(await articleImageStore().read(orphan)).not.toBeNull();
  }, 15_000);

  it("sweeps day-old files that no row describes, and day-old partial writes, and keeps the rest", async () => {
    const described = await storedImage(Buffer.from("png"), "3 days");
    await ageFile(described);
    const store = articleImageStore();
    const oldOrphan = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
    const newOrphan = "bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee";
    await store.put(oldOrphan, Buffer.from("x"), "image/png");
    await store.put(newOrphan, Buffer.from("x"), "image/png");
    await ageFile(oldOrphan);
    const partial = join(articleImageDirectory(), "bb", `.${newOrphan}.0123456789abcdef.tmp`);
    await writeFile(partial, "partial");
    await utimes(partial, twoDaysAgo(), twoDaysAgo());

    expect(await sweepOrphanedImageFiles()).toBe(2);
    expect((await storedFiles()).sort()).toEqual([described, newOrphan].sort());
    // The partial write is gone. The described image's random id may also start with "bb" (1 run in
    // 256), so it's left out of this check; the line above already says it was kept.
    expect((await readdir(join(articleImageDirectory(), "bb"))).filter((name) => name !== described)).toEqual([newOrphan]);
    expect(await sweepOrphanedImageFiles()).toBe(0);
  });

  it("does nothing when the image directory doesn't exist yet", async () => {
    await storedImage(Buffer.from("png"));
    await rm(articleImageDirectory(), { recursive: true, force: true });
    expect(await sweepOrphanedImageFiles()).toBe(0);
  });

  it("leaves every file alone while the database has no images, as when it waits for a restore", async () => {
    const orphan = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
    await articleImageStore().put(orphan, Buffer.from("x"), "image/png");
    await ageFile(orphan);
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(await sweepOrphanedImageFiles()).toBe(0);
    expect(await storedFiles()).toEqual([orphan]);
    expect(JSON.parse(warned.mock.calls[0][0] as string)).toMatchObject({
      level: "warn",
      message: "Skipped sweeping the article image store: the database has no images yet.",
    });
  });
});

describe("exporting and importing images", () => {
  async function importContent(json: string, actorId: string) {
    const parsed = parseContentTransfer(json);
    if ("issues" in parsed) throw new Error(parsed.issues.join("\n"));
    const digest = "0".repeat(64);
    const preview = await planContentTransfer(parsed.data, "update", actorId, digest);
    if (!("token" in preview) || !preview.token) return preview;
    return planContentTransfer(parsed.data, "update", actorId, digest, preview.token);
  }

  /** The export with its one article given a new slug, so importing it adds an article that needs the images. */
  function asNewArticle(json: string, change: (image: { id: string; data: string }) => void = () => {}) {
    const data = JSON.parse(json) as { articles: { slug: string }[]; images: { id: string; data: string }[]; redirects: unknown[] };
    data.articles[0].slug = uniqueSlug("imported");
    data.redirects = [];
    data.images.forEach(change);
    return JSON.stringify(data);
  }

  it("exports stored and not-yet-moved images, and imports them as files with their checksums", async () => {
    const actor = await signIn();
    const fileImage = await uploaded(await phonePhoto(900, 600));
    const legacyBytes = await phonePhoto(300, 200);
    const legacy = await legacyImage(legacyBytes);
    const topicSlug = await createTopic();
    await createArticle({ topicSlug, published: true, body: withImages(fileImage, legacy) });
    const fileBytes = (await articleImageStore().read(fileImage))!;

    const exported = await exportContentTransfer("topic", topicSlug, actor);
    if ("error" in exported) throw new Error(exported.error);
    const images = (JSON.parse(exported.json) as { images: { id: string; data: string }[] }).images;
    expect(new Map(images.map(({ id, data }) => [id, Buffer.from(data, "base64")]))).toEqual(new Map([
      [fileImage, fileBytes],
      [legacy, legacyBytes],
    ]));

    // As if importing into another site: neither image exists there.
    await queryRows("DELETE FROM article_images WHERE id = ANY($1::uuid[])", [[fileImage, legacy]]);
    await articleImageStore().remove([fileImage, legacy]);
    expect(await importContent(asNewArticle(exported.json), actor)).toMatchObject({ summary: { images: { created: 2, reused: 0 } } });
    for (const [id, bytes] of [[fileImage, fileBytes], [legacy, legacyBytes]] as const) {
      expect((await articleImageStore().read(id))!.equals(bytes)).toBe(true);
      expect(await imageRow(id)).toMatchObject({ content: null, byteSize: bytes.length, sha256: sha256(bytes) });
    }
    expect(await imageRow(fileImage)).toMatchObject({ width: 900, height: 600 });

    // The same images again match by checksum; changed bytes under the same id are refused.
    expect(await importContent(asNewArticle(exported.json), actor)).toMatchObject({ summary: { images: { created: 0, reused: 2 } } });
    const other = await sharp({ create: { width: 10, height: 10, channels: 3, background: "#00ff00" } }).jpeg().toBuffer();
    const conflicting = asNewArticle(exported.json, (image) => {
      if (image.id === fileImage) image.data = other.toString("base64");
    });
    expect(await importContent(conflicting, actor)).toMatchObject({
      issues: [expect.stringContaining(`Image “${fileImage}”`)],
    });
  });

  it("keeps an apply's transaction open while it writes slow image files", async () => {
    const actor = await signIn();
    const bytes = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#0000ff" } }).png().toBuffer();
    const id = await storedImage(bytes);
    const topicSlug = await createTopic();
    await createArticle({ topicSlug, published: true, body: withImages(id) });
    const exported = await exportContentTransfer("topic", topicSlug, actor);
    if ("error" in exported) throw new Error(exported.error);
    // As if importing into another site, where the image doesn't exist.
    await queryRows("DELETE FROM article_images WHERE id = $1", [id]);
    await articleImageStore().remove([id]);

    // The app's pool, with an idle-in-transaction limit shorter than one file write here takes.
    const pools = globalThis as typeof globalThis & { knowledgeBasePool?: Pool };
    const appPool = pools.knowledgeBasePool;
    const impatient = new Pool({ connectionString: process.env.DATABASE_URL, idle_in_transaction_session_timeout: 300 });
    impatient.on("error", () => undefined);
    const put = LocalArticleImageStore.prototype.put;
    vi.spyOn(LocalArticleImageStore.prototype, "put").mockImplementation(async function (this: LocalArticleImageStore, ...args) {
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      return put.apply(this, args);
    });
    pools.knowledgeBasePool = impatient;
    try {
      expect(await importContent(asNewArticle(exported.json), actor)).toMatchObject({ summary: { images: { created: 1, reused: 0 } } });
    } finally {
      pools.knowledgeBasePool = appPool;
      await impatient.end();
    }
    expect((await articleImageStore().read(id))!.equals(bytes)).toBe(true);
    expect(await imageRow(id)).toMatchObject({ byteSize: bytes.length, sha256: sha256(bytes) });
  });

  it("refuses to export an article whose image file is missing or altered", async () => {
    const actor = await signIn();
    const id = await uploaded(await phonePhoto(400, 300));
    const topicSlug = await createTopic();
    const { slug } = await createArticle({ topicSlug, body: withImages(id) });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const refusal = {
      error: `Article “${slug}” references an uploaded image that could not be found. Remove the image or upload it again, then export again.`,
    };

    await writeFile(filePath(id), "altered");
    expect(await exportContentTransfer("topic", topicSlug, actor)).toEqual(refusal);
    await rm(filePath(id));
    expect(await exportContentTransfer("topic", topicSlug, actor)).toEqual(refusal);
  });
});
