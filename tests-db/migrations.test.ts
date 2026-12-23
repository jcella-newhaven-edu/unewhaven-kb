import type { Client } from "pg";
import { afterAll, describe, expect, it } from "vitest";
import {
  applySqlFile,
  applySqlFiles,
  createDatabase,
  dropDatabase,
  migrationFiles,
  schemaFile,
  seedFile,
  testDatabaseAdminUrl,
  withClient,
} from "./database";

const adminUrl = testDatabaseAdminUrl();
const created: string[] = [];

afterAll(async () => {
  for (const name of created) await dropDatabase(adminUrl, name);
});

/** A database of its own, so these tests can re-run setup files without touching the shared one. */
async function freshDatabase(files: string[]) {
  const database = await createDatabase(adminUrl);
  created.push(database.name);
  await applySqlFiles(database.url, files);
  return database.url;
}

/** Everything the schema and migrations define, in a stable order. */
async function schemaSnapshot(client: Client) {
  const query = async (sql: string) => (await client.query(sql)).rows;
  return {
    columns: await query(
      `SELECT table_name, column_name, ordinal_position, data_type, udt_name, is_nullable, column_default,
              is_generated, generation_expression, is_identity
       FROM information_schema.columns WHERE table_schema = 'public'
       ORDER BY table_name, ordinal_position`,
    ),
    relations: await query(
      `SELECT c.relname, c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' ORDER BY c.relname`,
    ),
    indexes: await query("SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY indexname"),
    constraints: await query(
      `SELECT conrelid::regclass::text AS relation, conname, contype, pg_get_constraintdef(oid) AS definition
       FROM pg_constraint WHERE connamespace = 'public'::regnamespace ORDER BY relation, conname`,
    ),
    triggers: await query(
      `SELECT tgrelid::regclass::text AS relation, tgname, tgenabled, pg_get_triggerdef(oid) AS definition
       FROM pg_trigger WHERE NOT tgisinternal ORDER BY relation, tgname`,
    ),
    functions: await query(
      `SELECT proname, pg_get_function_identity_arguments(oid) AS arguments, pg_get_functiondef(oid) AS definition
       FROM pg_proc WHERE pronamespace = 'public'::regnamespace ORDER BY proname, arguments`,
    ),
    views: await query("SELECT viewname, definition FROM pg_views WHERE schemaname = 'public' ORDER BY viewname"),
  };
}

async function count(client: Client, sql: string, values: unknown[] = []) {
  const { rows: [row] } = await client.query<{ count: number }>(`SELECT (${sql})::integer AS count`, values);
  return row.count;
}

const sampleSlug = "cloud-dev-reset-password";
const sampleTopic = "cloud-dev-it";

describe("schema and migrations", () => {
  it("apply to a fresh database in name order, with the expected objects", async () => {
    // db/Dockerfile relies on three-digit names sorting between 000-schema.sql and 999-content.sql.
    for (const file of migrationFiles) expect(file.split("/").at(-1)).toMatch(/^\d{3}-[a-z0-9-]+\.sql$/);
    expect(migrationFiles.length).toBeGreaterThanOrEqual(10);

    const url = await freshDatabase([schemaFile, ...migrationFiles]);
    await withClient(url, async (client) => {
      const { rows: [objects] } = await client.query<Record<string, string | null>>(
        `SELECT to_regclass('public.admin_oidc_transactions')::text AS oidc,
                to_regclass('public.admin_oidc_transactions_expires_at')::text AS "oidcIndex",
                to_regclass('public.article_revisions')::text AS revisions,
                to_regclass('public.search_no_result_clients')::text AS clients,
                to_regclass('public.articles_image_sources')::text AS "imageIndex"`,
      );
      expect(objects).toEqual({
        oidc: null,
        oidcIndex: null,
        revisions: "article_revisions",
        clients: "search_no_result_clients",
        imageIndex: "articles_image_sources",
      });
    });
  });

  it("can run again without changing the schema", async () => {
    const url = await freshDatabase([schemaFile, ...migrationFiles, seedFile]);
    await withClient(url, async (client) => {
      const before = await schemaSnapshot(client);
      for (const file of [schemaFile, ...migrationFiles]) await applySqlFile(client, file);
      const after = await schemaSnapshot(client);
      expect(after).toEqual(before);
      // admin_oidc_transactions is created by 001 and dropped again by 010 on every run.
      const { rows: [{ oidc }] } = await client.query("SELECT to_regclass('public.admin_oidc_transactions') AS oidc");
      expect(oidc).toBeNull();
      // 005's baseline capture does not add a second baseline for the sample article.
      expect(await count(client, "SELECT count(*) FROM article_revisions WHERE article_slug = $1", [sampleSlug])).toBe(1);
    });
  });

  it("captures a baseline revision and topic membership for content loaded before the migrations", async () => {
    // The upgrade path: an older database that has only the base schema and its content.
    const url = await freshDatabase([schemaFile, seedFile, ...migrationFiles]);
    await withClient(url, async (client) => {
      const { rows } = await client.query(
        "SELECT kind, slug, published, topic_slugs AS \"topicSlugs\" FROM article_revisions WHERE article_slug = $1",
        [sampleSlug],
      );
      expect(rows).toEqual([{ kind: "baseline", slug: sampleSlug, published: true, topicSlugs: [sampleTopic] }]);
      expect(await count(client, "SELECT count(*) FROM article_topics WHERE article_slug = $1", [sampleSlug])).toBe(1);
    });
  });
});

describe("db/dev-seed.sql", () => {
  it("seeds an empty knowledge base and does nothing when run again", async () => {
    const url = await freshDatabase([schemaFile, ...migrationFiles, seedFile]);
    await withClient(url, async (client) => {
      expect(await count(client, "SELECT count(*) FROM articles WHERE slug = $1 AND published", [sampleSlug])).toBe(1);
      expect(await count(client, "SELECT count(*) FROM topics WHERE slug = $1", [sampleTopic])).toBe(1);

      await applySqlFile(client, seedFile);
      expect(await count(client, "SELECT count(*) FROM articles")).toBe(1);
      expect(await count(client, "SELECT count(*) FROM topics")).toBe(1);
    });
  });

  it("does not bring back the sample article after it is renamed", async () => {
    const url = await freshDatabase([schemaFile, ...migrationFiles, seedFile]);
    await withClient(url, async (client) => {
      await client.query("UPDATE articles SET slug = 'renamed-sample' WHERE slug = $1", [sampleSlug]);
      // The rename leaves a redirect at the old slug, which an insert there would collide with.
      expect(await count(client, "SELECT count(*) FROM article_slug_redirects WHERE old_slug = $1", [sampleSlug])).toBe(1);

      await applySqlFile(client, seedFile);
      const { rows } = await client.query("SELECT slug FROM articles ORDER BY slug");
      expect(rows).toEqual([{ slug: "renamed-sample" }]);
    });
  });

  it("does not bring back the sample article after it is deleted while topics remain", async () => {
    const url = await freshDatabase([schemaFile, ...migrationFiles, seedFile]);
    await withClient(url, async (client) => {
      await client.query("DELETE FROM articles WHERE slug = $1", [sampleSlug]);
      await applySqlFile(client, seedFile);
      expect(await count(client, "SELECT count(*) FROM articles")).toBe(0);
      expect(await count(client, "SELECT count(*) FROM topics")).toBe(1);
    });
  });

  it("leaves a knowledge base with other content alone", async () => {
    const url = await freshDatabase([schemaFile, ...migrationFiles]);
    await withClient(url, async (client) => {
      await client.query("INSERT INTO topics (slug, title) VALUES ('accounts', 'Accounts')");
      await applySqlFile(client, seedFile);
      expect(await count(client, "SELECT count(*) FROM articles")).toBe(0);
      expect((await client.query("SELECT slug FROM topics")).rows).toEqual([{ slug: "accounts" }]);
    });
  });
});
