import type { Pool } from "pg";
import { afterAll, inject } from "vitest";

// lib/postgres.ts reads DATABASE_URL when it opens its pool, on the first query.
process.env.DATABASE_URL = inject("databaseUrl");

afterAll(async () => {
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
