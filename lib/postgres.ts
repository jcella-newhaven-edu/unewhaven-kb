import "server-only";
import { Pool, type PoolClient, type QueryResultRow } from "pg";
import { log } from "@/lib/log";

// Reuse the pools across module reloads during development.
const globalForPostgres = globalThis as typeof globalThis & {
  knowledgeBasePool?: Pool;
  knowledgeBaseLookupPool?: Pool;
};

/** proxy.ts gives up on its slug lookup after this long, and so does PostgreSQL. */
export const LOOKUP_TIMEOUT_MS = 400;

/**
 * Rejects with `message` if the promise hasn't settled after `ms`. Only the wait stops: a query
 * keeps running until its pool's statement_timeout ends it.
 */
export function withTimeout<T>(promise: Promise<T>, ms: number, message = `timed out after ${ms} ms`): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function connectionString() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set. Add it to .env.local.");
  return url;
}

function getPool(): Pool {
  if (globalForPostgres.knowledgeBasePool) return globalForPostgres.knowledgeBasePool;

  const pool = new Pool({
    connectionString: connectionString(),
    application_name: "unewhaven-kb",
    connectionTimeoutMillis: 5000,
    // Server-side limits so a request cannot wait forever, e.g. behind a content import's locks.
    // Imports, exports and image cleanup set their own limits with SET LOCAL.
    statement_timeout: 30_000,
    lock_timeout: 10_000,
    idle_in_transaction_session_timeout: 60_000,
    allowExitOnIdle: true,
  });
  pool.on("error", (error) => log("error", "PostgreSQL idle connection error.", { error }));
  globalForPostgres.knowledgeBasePool = pool;
  return pool;
}

// A separate small pool for proxy.ts, so a lookup it gave up on never waits in line with
// page queries. Waiting for a connection and running the query both stop at the timeout.
function getLookupPool(): Pool {
  if (globalForPostgres.knowledgeBaseLookupPool) return globalForPostgres.knowledgeBaseLookupPool;

  const pool = new Pool({
    connectionString: connectionString(),
    application_name: "unewhaven-kb-proxy",
    max: 2,
    connectionTimeoutMillis: LOOKUP_TIMEOUT_MS,
    statement_timeout: LOOKUP_TIMEOUT_MS,
    allowExitOnIdle: true,
  });
  pool.on("error", (error) => log("error", "PostgreSQL idle lookup connection error.", { error }));
  globalForPostgres.knowledgeBaseLookupPool = pool;
  return pool;
}

export async function queryRows<Row extends QueryResultRow>(sql: string, values: unknown[] = []): Promise<Row[]> {
  const { rows } = await getPool().query<Row>(sql, values);
  return rows;
}

/** A quick read for proxy.ts on its own pool. Fails after LOOKUP_TIMEOUT_MS rather than queue. */
export async function queryLookupRows<Row extends QueryResultRow>(sql: string, values: unknown[] = []): Promise<Row[]> {
  const { rows } = await getLookupPool().query<Row>(sql, values);
  return rows;
}

export async function withTransaction<Result>(run: (client: PoolClient) => Promise<Result>): Promise<Result> {
  const client = await getPool().connect();
  let discard = false;
  try {
    await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    const result = await run(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    client.release(discard);
  }
}
