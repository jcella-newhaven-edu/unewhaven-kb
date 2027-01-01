import "server-only";
import { randomBytes } from "node:crypto";
import { mkdir, open, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { isArticleImageId } from "@/lib/article-media";

// Where uploaded images' bytes live. PostgreSQL keeps one article_images row per image (its type,
// size, checksum and dimensions, and the row that saves and cleanup lock), and this store keeps the
// bytes, named by the image's id. Keeping bytes out of the database keeps it and its backups small,
// and lets a CDN or object store take over later.
//
// Only this module touches the bytes. To move images to object storage, write another
// ArticleImageStore (put an object, get it, delete it, list keys with their age) and return it from
// articleImageStore(); the routes, cleanup and content transfer stay as they are, and the public
// address stays /api/article-images/<id>.

export interface ArticleImageStore {
  /** Saves an image's bytes under its id, replacing any bytes already there. */
  put(id: string, bytes: Buffer, contentType: string): Promise<void>;
  /** An image's bytes, or null when the store has none for that id. */
  read(id: string): Promise<Buffer | null>;
  /** When an image's bytes were last written, or null when the store has none. */
  modifiedAt(id: string): Promise<Date | null>;
  /** Removes the bytes of these images. Ids with no bytes are skipped. */
  remove(ids: readonly string[]): Promise<void>;
  /** Every stored image, with when its bytes were written, for the orphan sweep. */
  list(): AsyncIterable<{ id: string; modified: Date }>;
  /** Removes partial writes left by a crash that are older than the cutoff. Returns how many. */
  removeStaleTemporaryFiles(olderThan: Date): Promise<number>;
  /** Throws if the store can't be written to, so a misconfigured volume shows at startup. */
  checkWritable(): Promise<void>;
}

const defaultProductionDirectory = "/app/data/article-images";
const shardPattern = /^[0-9a-f]{2}$/;
// A write in progress: ".<id>.<random>.tmp" in the image's own directory, so the rename is atomic.
const temporaryPattern = /^\.[0-9a-f-]{36}\.[0-9a-f]{16}\.tmp$/;

/**
 * The image directory: ARTICLE_IMAGE_DIR, or /app/data/article-images when NODE_ENV is production
 * (the Docker image's volume; also `next start` and the standalone server), or otherwise
 * data/article-images under the working directory. Read on each call, so tests can point each file
 * at its own directory.
 */
export function articleImageDirectory() {
  const configured = process.env.ARTICLE_IMAGE_DIR?.trim();
  if (configured) return resolve(configured);
  return process.env.NODE_ENV === "production" ? defaultProductionDirectory : resolve(process.cwd(), "data", "article-images");
}

function missing(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

/**
 * Flushes a directory's entries to disk, so a file created or renamed in it survives a power cut.
 * Linux and macOS allow this; Windows can't open a directory, and there it is skipped.
 */
async function syncDirectory(path: string) {
  let handle;
  try {
    handle = await open(path, "r");
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && (error.code === "EISDIR" || error.code === "EPERM")) return;
    throw error;
  }
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/**
 * Stores each image as <directory>/<first two characters of the id>/<id>, so no one directory holds
 * every file. The id is checked before it is used in a path, so nothing can name a file outside the
 * directory. The content type stays in the database, so files have no extension.
 */
export class LocalArticleImageStore implements ArticleImageStore {
  constructor(private readonly directory: string) {}

  private shard(id: string) {
    if (!isArticleImageId(id)) throw new Error("Not an article image id.");
    return join(this.directory, id.slice(0, 2));
  }

  private file(id: string) {
    return join(this.shard(id), id);
  }

  /**
   * Resolves only once the file is on disk, not just in the operating system's cache. Callers then
   * commit a row that relies on it, and moving an image from the database clears the database's
   * copy, so a power cut just after the commit must not leave an empty or missing file.
   */
  async put(id: string, bytes: Buffer) {
    const shard = this.shard(id);
    // mkdir returns the first directory it had to create, if any: then the directories above it
    // gained an entry, which is flushed too.
    const created = await mkdir(shard, { recursive: true });
    // Write beside the final name, then rename over it: readers see the old file or the whole new
    // one, never part of one.
    const temporary = join(shard, `.${id}.${randomBytes(8).toString("hex")}.tmp`);
    try {
      const handle = await open(temporary, "wx");
      try {
        await handle.writeFile(bytes);
        await handle.sync();
      } finally {
        await handle.close();
      }
      await rename(temporary, this.file(id));
    } catch (error) {
      await rm(temporary, { force: true }).catch(() => undefined);
      throw error;
    }
    // The rename is an entry in the shard directory, which needs its own flush.
    await syncDirectory(shard);
    if (created) {
      for (let directory = dirname(shard); ; directory = dirname(directory)) {
        await syncDirectory(directory);
        if (directory === dirname(created) || directory === dirname(directory)) break;
      }
    }
  }

  async read(id: string) {
    try {
      return await readFile(this.file(id));
    } catch (error) {
      if (missing(error)) return null;
      throw error;
    }
  }

  async modifiedAt(id: string) {
    return this.modified(this.file(id));
  }

  async remove(ids: readonly string[]) {
    for (const id of ids) await rm(this.file(id), { force: true });
  }

  private async shards() {
    try {
      const entries = await readdir(this.directory, { withFileTypes: true });
      return entries.filter((entry) => entry.isDirectory() && shardPattern.test(entry.name)).map(({ name }) => name);
    } catch (error) {
      // No directory yet: nothing has been stored.
      if (missing(error)) return [];
      throw error;
    }
  }

  private async entries(shard: string) {
    try {
      return await readdir(join(this.directory, shard), { withFileTypes: true });
    } catch (error) {
      if (missing(error)) return [];
      throw error;
    }
  }

  private async modified(path: string) {
    try {
      return (await stat(path)).mtime;
    } catch (error) {
      // Removed since it was listed.
      if (missing(error)) return null;
      throw error;
    }
  }

  async *list() {
    for (const shard of await this.shards()) {
      for (const entry of await this.entries(shard)) {
        // Only files named by an id in the right shard; anything else here isn't the app's.
        if (!entry.isFile() || !isArticleImageId(entry.name) || !entry.name.startsWith(shard)) continue;
        const modified = await this.modified(join(this.directory, shard, entry.name));
        if (modified) yield { id: entry.name, modified };
      }
    }
  }

  async checkWritable() {
    await mkdir(this.directory, { recursive: true });
    const probe = join(this.directory, `.write-check.${randomBytes(8).toString("hex")}`);
    await writeFile(probe, "", { flag: "wx" });
    await rm(probe, { force: true });
  }

  async removeStaleTemporaryFiles(olderThan: Date) {
    let removed = 0;
    for (const shard of await this.shards()) {
      for (const entry of await this.entries(shard)) {
        if (!entry.isFile() || !temporaryPattern.test(entry.name)) continue;
        const path = join(this.directory, shard, entry.name);
        const modified = await this.modified(path);
        if (modified && modified < olderThan) {
          await rm(path, { force: true });
          removed += 1;
        }
      }
    }
    return removed;
  }
}

/** The store the app uses: for now, files under articleImageDirectory(). */
export function articleImageStore(): ArticleImageStore {
  return new LocalArticleImageStore(articleImageDirectory());
}
