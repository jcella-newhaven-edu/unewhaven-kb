// A content import's hold on a site-wide table, to test that a save waits for it instead of
// deadlocking with it.
import { Client } from "pg";

/**
 * Runs `save` while another connection holds `table` as a content import's apply does (SHARE ROW
 * EXCLUSIVE), then, once the save is waiting for a lock, changes row `id` as the import would and
 * commits. A save that locks the row before the table deadlocks with that change, and one side
 * fails; a save that takes the table lock first waits, then finds the row changed.
 */
export async function saveDuringImport<Result>(table: string, id: string, save: () => Promise<Result>): Promise<Result> {
  const importer = new Client({ connectionString: process.env.DATABASE_URL });
  await importer.connect();
  try {
    await importer.query("BEGIN");
    await importer.query(`LOCK TABLE ${table} IN SHARE ROW EXCLUSIVE MODE`);
    const saving = save().then((result) => ({ result }), (error: unknown) => ({ error }));
    const deadline = Date.now() + 5_000;
    for (;;) {
      const { rows: [{ waiting }] } = await importer.query<{ waiting: number }>(
        "SELECT count(*)::integer AS waiting FROM pg_locks WHERE NOT granted AND pid <> pg_backend_pid()",
      );
      if (waiting) break;
      if (Date.now() > deadline) throw new Error("The save never waited for the import's lock.");
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    await importer.query(`UPDATE ${table} SET updated_at = statement_timestamp() WHERE id = $1`, [id]);
    await importer.query("COMMIT");
    const outcome = await saving;
    if ("error" in outcome) throw outcome.error;
    return outcome.result;
  } finally {
    await importer.query("ROLLBACK").catch(() => {});
    await importer.end();
  }
}
