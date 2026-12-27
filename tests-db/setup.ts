import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Pool } from "pg";
import { afterAll, inject } from "vitest";

// lib/postgres.ts reads DATABASE_URL when it opens its pool, on the first query.
process.env.DATABASE_URL = inject("databaseUrl");
// Each test file stores image files in a directory of its own, removed when the file ends.
const imageDirectory = mkdtempSync(join(tmpdir(), "kb-test-images-"));
process.env.ARTICLE_IMAGE_DIR = imageDirectory;

afterAll(async () => {
  rmSync(imageDirectory, { recursive: true, force: true });
  // Close the app's pool so the run's database can be dropped without waiting for idle clients.
  const pool = (globalThis as typeof globalThis & { knowledgeBasePool?: Pool }).knowledgeBasePool;
  if (pool) {
    delete (globalThis as typeof globalThis & { knowledgeBasePool?: Pool }).knowledgeBasePool;
    await pool.end();
  }
  // The proxy's slug lookups have their own pool.
  const lookup = (globalThis as typeof globalThis & { knowledgeBaseLookupPool?: Pool }).knowledgeBaseLookupPool;
  if (lookup) {
    delete (globalThis as typeof globalThis & { knowledgeBaseLookupPool?: Pool }).knowledgeBaseLookupPool;
    await lookup.end();
  }
});
