// Creates, migrates and drops the throwaway databases the PostgreSQL tests run against.
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Client } from "pg";

const dbDirectory = fileURLToPath(new URL("../db/", import.meta.url));

export const schemaFile = `${dbDirectory}schema.sql`;
export const seedFile = `${dbDirectory}dev-seed.sql`;
// The production seed adds nothing; production content arrives through the admin JSON import.
export const prodSeedFile = `${dbDirectory}prod-seed.sql`;
// Schema changes made after db/schema.sql, if any, in name order, as db/Dockerfile and the README's
// setup loop apply them. Only *.sql files run, so the README there is left out.
export const migrationsDirectory = `${dbDirectory}migrations/`;
export const migrationFiles = readdirSync(migrationsDirectory)
  .filter((name) => name.endsWith(".sql"))
  .sort()
  .map((name) => `${migrationsDirectory}${name}`);

export function testDatabaseAdminUrl() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error(
      "TEST_DATABASE_URL is not set. The database tests need a PostgreSQL role that can create databases, " +
      "for example TEST_DATABASE_URL='postgresql://postgres:password@127.0.0.1:5432/postgres' npm run test:db",
    );
  }
  return url;
}

function databaseUrl(adminUrl: string, database: string) {
  let url: URL;
  try {
    url = new URL(adminUrl);
  } catch {
    throw new Error("TEST_DATABASE_URL must be a postgresql:// URL.");
  }
  url.pathname = `/${database}`;
  return url.toString();
}

async function withClient<Result>(connectionString: string, run: (client: Client) => Promise<Result>) {
  const client = new Client({ connectionString, application_name: "unewhaven-kb-db-tests" });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

/** Creates an empty, uniquely named database and returns its connection string. */
export async function createDatabase(adminUrl: string) {
  const name = `kb_test_${randomBytes(6).toString("hex")}`;
  await withClient(adminUrl, (client) => client.query(`CREATE DATABASE "${name}" TEMPLATE template0`));
  return { name, url: databaseUrl(adminUrl, name) };
}

export async function dropDatabase(adminUrl: string, name: string) {
  // FORCE ends any connection a test left open.
  await withClient(adminUrl, (client) => client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`));
}

/**
 * Runs a SQL file as one multi-statement simple query, like `psql -v ON_ERROR_STOP=1 -f`.
 * The files have no psql meta-commands; this refuses any that are added rather than misread them.
 */
export async function applySqlFile(client: Client, file: string) {
  const sql = readFileSync(file, "utf8");
  if (/^\s*\\/m.test(sql)) throw new Error(`${file} uses a psql meta-command, which the tests cannot run.`);
  try {
    await client.query(sql);
  } catch (error) {
    // A failed BEGIN ... COMMIT script leaves its transaction open and aborted.
    await client.query("ROLLBACK").catch(() => undefined);
    throw new Error(`${file} failed: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

export async function applySqlFiles(connectionString: string, files: string[]) {
  await withClient(connectionString, async (client) => {
    for (const file of files) await applySqlFile(client, file);
  });
}

export { withClient };
