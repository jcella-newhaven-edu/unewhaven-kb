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

    const url = await freshDatabase([schemaFile, ...migrationFiles]);
    await withClient(url, async (client) => {
      const { rows: [objects] } = await client.query<Record<string, string | null>>(
        `SELECT to_regclass('public.article_revisions')::text AS revisions,
                to_regclass('public.search_no_result_clients')::text AS clients,
                to_regclass('public.articles_image_sources')::text AS "imageIndex",
                to_regclass('public.articles_published_topic_title')::text AS "topicIndex"`,
      );
      expect(objects).toEqual({
        revisions: "article_revisions",
        clients: "search_no_result_clients",
        imageIndex: "articles_image_sources",
        topicIndex: null,
      });
    });
  });

  it("can run again without changing the schema or existing content", async () => {
    const url = await freshDatabase([schemaFile, ...migrationFiles, seedFile]);
    await withClient(url, async (client) => {
      // Content as editors leave it: an edited article with a secondary topic, history, a pending
      // draft, and a redirect from an old slug.
      await client.query(
        `INSERT INTO topics (slug, title, description, sort_order, parent_slug)
         VALUES ('accounts', 'Accounts', 'Sign-in help', 2, $1)`,
        [sampleTopic],
      );
      await client.query(
        `UPDATE articles
         SET summary = 'An editorial summary.', published_at = updated, review_due_on = DATE '2026-07-01'
         WHERE slug = $1`,
        [sampleSlug],
      );
      await client.query("INSERT INTO article_topics (article_slug, topic_slug) VALUES ($1, $2), ($1, 'accounts')", [
        sampleSlug,
        sampleTopic,
      ]);
      await client.query(
        `INSERT INTO article_revisions (article_slug, slug, title, summary, topic_slug, topic_slugs, body, body_text,
                                        published, kind, created_at)
         SELECT slug, slug, title, summary, topic_slug, ARRAY[topic_slug, 'accounts'], body, body_text, published,
                'published', updated
         FROM articles WHERE slug = $1`,
        [sampleSlug],
      );
      await client.query(
        `INSERT INTO article_working_drafts (article_slug, slug, title, summary, topic_slug, topic_slugs, body,
                                             body_text, updated)
         SELECT slug, slug, 'A retitled draft', summary, topic_slug, ARRAY[topic_slug, 'accounts'], body, body_text,
                statement_timestamp()
         FROM articles WHERE slug = $1`,
        [sampleSlug],
      );
      await client.query("INSERT INTO article_slug_redirects (old_slug, article_slug) VALUES ('old-reset-password', $1)", [
        sampleSlug,
      ]);

      const content = async () => {
        const rows = async (table: string, order: string) =>
          (await client.query(`SELECT to_jsonb(t) AS row FROM ${table} t ORDER BY ${order}`)).rows.map(({ row }) => row);
        return {
          articles: await rows("articles", "slug"),
          articleTopics: await rows("article_topics", "article_slug, topic_slug"),
          revisions: await rows("article_revisions", "id"),
          workingDrafts: await rows("article_working_drafts", "article_slug"),
          redirects: await rows("article_slug_redirects", "old_slug"),
          topics: await rows("topics", "slug"),
        };
      };
      const before = { schema: await schemaSnapshot(client), content: await content() };
      expect(before.content.articles).toHaveLength(1);
      expect(before.content.articleTopics).toHaveLength(2);
      expect(before.content.revisions).toHaveLength(1);
      expect(before.content.workingDrafts).toHaveLength(1);
      expect(before.content.redirects).toHaveLength(1);
      expect(before.content.topics).toHaveLength(2);

      for (const file of [schemaFile, ...migrationFiles]) await applySqlFile(client, file);
      expect({ schema: await schemaSnapshot(client), content: await content() }).toEqual(before);
    });
  });
});

describe("013-normalize-legacy-content.sql", () => {
  const before013 = migrationFiles.filter((file) => file.split("/").at(-1)! < "013");
  const from013 = migrationFiles.filter((file) => !before013.includes(file));

  const doc = (...lines: string[]) => ({
    type: "doc",
    content: lines.map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })),
  });
  const realBody = doc("Real content");
  const updated = "2024-03-04T05:06:07.123456Z";

  /** Every row of the content tables, keyed so rows can be compared one by one. */
  async function rows(client: Client) {
    const read = async (table: string, key: string) => {
      const { rows: found } = await client.query<{ key: string; row: Record<string, unknown> }>(
        `SELECT ${key} AS key, to_jsonb(t) AS row FROM ${table} t`,
      );
      return Object.fromEntries(found.map(({ key: rowKey, row }) => [rowKey, row]));
    };
    return {
      topics: await read("topics", "slug"),
      articles: await read("articles", "slug"),
      drafts: await read("article_working_drafts", "article_slug"),
      revisions: await read("article_revisions", "title"),
    };
  }

  it("gives text-only bodies a paragraph per line and top-level topics a NULL parent, once", async () => {
    const url = await freshDatabase([schemaFile, ...before013]);
    await withClient(url, async (client) => {
      await client.query(
        `INSERT INTO topics (slug, title, parent_slug) VALUES
           ('legacy-top', 'Legacy top', ''), ('modern-top', 'Modern top', NULL),
           ('legacy-child', 'Legacy child', 'legacy-top'), ('modern-child', 'Modern child', 'modern-top')`,
      );
      const article = (slug: string, body: unknown, bodyText: string, published: boolean) => client.query(
        `INSERT INTO articles (slug, title, summary, topic_slug, body, body_text, published, updated, review_due_on)
         VALUES ($1, $1, 'Summary', 'legacy-child', $2::jsonb, $3, $4, $5, DATE '2027-01-01')`,
        [slug, JSON.stringify(body), bodyText, published, updated],
      );
      await article("text-only", {}, " First line \r\n\r\n\t Second\u00a0line  \n\nÜnïcode 😀\n", true);
      await article("empty-doc", { type: "doc", content: [] }, "Only text", false);
      await article("blank-paragraph", { type: "doc", content: [{ type: "paragraph" }] }, "Shown from body_text", true);
      await article("hidden-node", { type: "doc", content: [{ type: "unknown", content: [{ type: "text", text: "x" }] }] }, "Fallback", true);
      await article("paragraph-root", { type: "paragraph", content: [{ type: "text", text: "Root" }] }, "Root text", true);
      await article("not-a-doc", "text", "", false);
      await article("long-text", null, `${"word ".repeat(40_000)}\nend`, true);
      await article("real", realBody, "Real content", true);
      await article("empty-and-blank", { type: "doc", content: [{ type: "paragraph" }] }, "", false);
      await client.query(
        `INSERT INTO article_working_drafts (article_slug, slug, title, summary, topic_slug, topic_slugs, body, body_text, updated)
         VALUES ('text-only', 'text-only', 'Draft', '', 'legacy-child', ARRAY['legacy-child'], '[]', 'Draft line\n\n  indented  ', $1),
                ('real', 'real', 'Real draft', '', 'legacy-child', ARRAY['legacy-child'], $2::jsonb, 'Real content', $1)`,
        [updated, JSON.stringify(realBody)],
      );
      await client.query(
        `INSERT INTO article_revisions (article_slug, slug, title, summary, topic_slug, topic_slugs, body, body_text, published, kind, created_at)
         VALUES ('text-only', 'text-only', 'Old revision', '', 'legacy-child', ARRAY['legacy-child'], '{}', 'Revision one\nRevision two', true, 'published', $1),
                ('real', 'real', 'Real revision', '', 'legacy-child', ARRAY['legacy-child'], $2::jsonb, 'Real content', true, 'baseline', $1)`,
        [updated, JSON.stringify(realBody)],
      );

      const before = await rows(client);
      for (const file of from013) await applySqlFile(client, file);
      const after = await rows(client);

      const converted = {
        articles: {
          "text-only": doc("First line", "Second\u00a0line", "Ünïcode 😀"),
          "empty-doc": doc("Only text"),
          "blank-paragraph": doc("Shown from body_text"),
          "hidden-node": doc("Fallback"),
          "paragraph-root": doc("Root text"),
          "not-a-doc": { type: "doc", content: [{ type: "paragraph" }] },
          "long-text": doc("word ".repeat(40_000).trim(), "end"),
        },
        drafts: { "text-only": doc("Draft line", "indented") },
        revisions: { "Old revision": doc("Revision one", "Revision two") },
      };

      // Only the converted bodies and the empty parent changed: no timestamps, text, review state or new rows.
      expect(after).toEqual({
        topics: { ...before.topics, "legacy-top": { ...before.topics["legacy-top"], parent_slug: null } },
        articles: Object.fromEntries(Object.entries(before.articles).map(([slug, row]) =>
          [slug, slug in converted.articles ? { ...row, body: converted.articles[slug as keyof typeof converted.articles] } : row])),
        drafts: { ...before.drafts, "text-only": { ...before.drafts["text-only"], body: converted.drafts["text-only"] } },
        revisions: {
          ...before.revisions,
          "Old revision": { ...before.revisions["Old revision"], body: converted.revisions["Old revision"] },
        },
      });

      expect(await count(client, "SELECT count(*) FROM article_revisions")).toBe(2);
      await expect(client.query("UPDATE topics SET parent_slug = '' WHERE slug = 'modern-top'"))
        .rejects.toThrow(/topics_parent_slug_not_empty/);

      // A deploy runs everything again; nothing changes the second time.
      const schema = await schemaSnapshot(client);
      for (const file of [schemaFile, ...migrationFiles]) await applySqlFile(client, file);
      expect(await rows(client)).toEqual(after);
      expect(await schemaSnapshot(client)).toEqual(schema);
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
