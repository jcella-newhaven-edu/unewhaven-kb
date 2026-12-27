import { chmod, mkdir, mkdtemp, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { articleImageDirectory, LocalArticleImageStore, type ArticleImageStore } from "@/lib/article-image-store";

// Records which files and directories the store flushes to disk.
const flushed = vi.hoisted(() => [] as string[]);
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    open: async (...args: Parameters<typeof actual.open>) => {
      const handle = await actual.open(...args);
      const sync = handle.sync.bind(handle);
      handle.sync = () => {
        flushed.push(String(args[0]));
        return sync();
      };
      return handle;
    },
  };
});

const id = "0f8fad5b-d9cb-469f-a165-70867728950e";
const other = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
let directory: string;
let store: ArticleImageStore;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "kb-image-store-"));
  store = new LocalArticleImageStore(directory);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(directory, { recursive: true, force: true });
});

async function listed() {
  const items = [];
  for await (const item of store.list()) items.push(item);
  return items;
}

describe("local image store", () => {
  it("writes an image under its id in a directory named by the id's first two characters", async () => {
    await store.put(id, Buffer.from("png bytes"), "image/png");
    expect(await readdir(join(directory, "0f"))).toEqual([id]);
    expect((await store.read(id))?.toString()).toBe("png bytes");
    expect(await store.modifiedAt(id)).toBeInstanceOf(Date);
  });

  it("replaces the whole file and leaves no partial write behind", async () => {
    await store.put(id, Buffer.from("first"), "image/png");
    await store.put(id, Buffer.from("second version"), "image/png");
    expect((await store.read(id))?.toString()).toBe("second version");
    expect(await readdir(join(directory, "0f"))).toEqual([id]);
  });

  it("flushes the file and the directories that gained an entry before it returns", async () => {
    // A row is committed straight after, and moving an image clears the database's copy, so the
    // file must survive a power cut.
    const root = join(directory, "new-root");
    const nested: ArticleImageStore = new LocalArticleImageStore(root);
    flushed.length = 0;
    await nested.put(id, Buffer.from("a"), "image/png");
    expect(flushed).toEqual([
      expect.stringMatching(new RegExp(`/0f/\\.${id}\\.[0-9a-f]{16}\\.tmp$`)),
      join(root, "0f"),
      root,
      directory,
    ]);

    // The shard already exists: only the file and the shard.
    flushed.length = 0;
    await nested.put("0f000000-0000-4000-8000-000000000000", Buffer.from("b"), "image/png");
    expect(flushed.slice(1)).toEqual([join(root, "0f")]);
  });

  it("returns null for an image it doesn't have, and for an empty directory", async () => {
    expect(await store.read(id)).toBeNull();
    expect(await store.modifiedAt(id)).toBeNull();
    expect(await listed()).toEqual([]);
    expect(await new LocalArticleImageStore(join(directory, "not-created")).read(id)).toBeNull();
  });

  it("refuses anything but a lowercase UUID before touching the file system", async () => {
    for (const bad of ["../../etc/passwd", `${id}/../x`, id.toUpperCase(), "", `${id}.png`, "0f/../../x"]) {
      await expect(store.put(bad, Buffer.from("x"), "image/png")).rejects.toThrow("Not an article image id.");
      await expect(store.read(bad)).rejects.toThrow("Not an article image id.");
      await expect(store.remove([bad])).rejects.toThrow("Not an article image id.");
    }
    expect(await readdir(directory)).toEqual([]);
  });

  it("removes images, skipping ones it doesn't have", async () => {
    await store.put(id, Buffer.from("a"), "image/png");
    await store.put(other, Buffer.from("b"), "image/png");
    await store.remove([id, "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"]);
    expect(await store.read(id)).toBeNull();
    expect((await store.read(other))?.toString()).toBe("b");
  });

  it("lists stored images with when they were written, ignoring files that aren't the app's", async () => {
    await store.put(id, Buffer.from("a"), "image/png");
    await store.put(other, Buffer.from("b"), "image/png");
    await writeFile(join(directory, "0f", "notes.txt"), "x");
    // In the wrong shard for its id.
    await mkdir(join(directory, "aa"));
    await writeFile(join(directory, "aa", id), "x");
    await writeFile(join(directory, "README"), "x");
    const items = await listed();
    expect(items.map((item) => item.id).sort()).toEqual([id, other]);
    expect(items.every(({ modified }) => modified instanceof Date)).toBe(true);
  });

  it("checks that it can write, creating its directory and leaving nothing behind", async () => {
    const nested = new LocalArticleImageStore(join(directory, "new", "images"));
    await nested.checkWritable();
    expect(await readdir(join(directory, "new", "images"))).toEqual([]);
    await chmod(directory, 0o500);
    try {
      await expect(new LocalArticleImageStore(join(directory, "other")).checkWritable()).rejects.toMatchObject({ code: "EACCES" });
    } finally {
      await chmod(directory, 0o700);
    }
  });

  it("removes partial writes older than the cutoff", async () => {
    await store.put(id, Buffer.from("a"), "image/png");
    const stale = join(directory, "0f", `.${id}.0123456789abcdef.tmp`);
    const fresh = join(directory, "0f", `.${id}.fedcba9876543210.tmp`);
    await writeFile(stale, "partial");
    await writeFile(fresh, "partial");
    const old = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    await utimes(stale, old, old);

    expect(await store.removeStaleTemporaryFiles(new Date(Date.now() - 24 * 60 * 60 * 1000))).toBe(1);
    expect((await readdir(join(directory, "0f"))).sort()).toEqual([`.${id}.fedcba9876543210.tmp`, id].sort());
  });
});

describe("image directory", () => {
  it("uses ARTICLE_IMAGE_DIR, else the Docker volume in production, else data/article-images", () => {
    vi.stubEnv("ARTICLE_IMAGE_DIR", "/srv/images");
    expect(articleImageDirectory()).toBe("/srv/images");
    vi.stubEnv("ARTICLE_IMAGE_DIR", "");
    vi.stubEnv("NODE_ENV", "production");
    expect(articleImageDirectory()).toBe("/app/data/article-images");
    vi.stubEnv("NODE_ENV", "development");
    expect(articleImageDirectory()).toBe(join(process.cwd(), "data", "article-images"));
  });
});
