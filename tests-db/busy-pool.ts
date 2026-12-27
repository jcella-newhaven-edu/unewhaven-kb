// Fills the app's page pool, to test what waits for a connection. tests-db/setup.ts closes both
// the page pool and the proxy's lookup pool after each file.
import type { Pool } from "pg";
import { queryRows, withTransaction } from "@/lib/postgres";

const pools = globalThis as typeof globalThis & { knowledgeBasePool?: Pool };

/** Runs `run` while open transactions hold every connection of the app's page pool. */
export async function whilePagePoolIsBusy<Result>(run: () => Promise<Result>): Promise<Result> {
  await queryRows("SELECT 1");
  const pool = pools.knowledgeBasePool!;
  const size = pool.options.max ?? 10;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let holding = 0;
  let allHeld!: () => void;
  const held = new Promise<void>((resolve) => { allHeld = resolve; });
  const holders = Array.from({ length: size }, () => withTransaction(async () => {
    if (++holding === size) allHeld();
    await gate;
  }));
  try {
    await held;
    // A page query now has to wait.
    const waiting = queryRows("SELECT 1");
    if (pool.waitingCount === 0) throw new Error("The page pool still has a free connection.");
    const result = await run();
    release();
    await waiting;
    return result;
  } finally {
    release();
    await Promise.all(holders);
  }
}
