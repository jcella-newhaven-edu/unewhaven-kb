import { readdirSync } from "node:fs";
import type { Client } from "pg";
import { afterAll, describe, expect, it } from "vitest";
import {
  applySqlFile,
  applySqlFiles,
  createDatabase,
  dropDatabase,
  migrationFiles,
  migrationsDirectory,
  prodSeedFile,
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

/** Everything db/schema.sql and any migrations define, in a stable order. */
async function schemaSnapshot(client: Client) {
  const query = async (sql: string) => (await client.query(sql)).rows;
  return {
    // Columns in order, numbered without the gaps dropped columns leave in ordinal_position, so a
    // column a migration adds back at the end compares equal to the same column in db/schema.sql.
    columns: await query(
      `SELECT table_name, column_name,
              row_number() OVER (PARTITION BY table_name ORDER BY ordinal_position)::integer AS position,
              data_type, udt_name, is_nullable, column_default, is_generated, generation_expression, is_identity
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

// Tables that migrations after db/schema.sql's baseline add. Dropping them from a fresh schema gives
// a database as it was before those migrations, which the migrations must bring back exactly.
const tablesAddedByMigrations = [
  "article_feedback_daily", "site_alerts", "audit_events", "article_review_requests", "search_synonym_groups", "article_related_guides",
  "article_view_daily", "getting_started_items", "getting_started_groups",
];
// Columns that migrations add to tables db/schema.sql's baseline already had. Dropping a column
// drops its constraints and indexes too.
const columnsAddedByMigrations = {
  articles: ["deleted_at", "deleted_by", "was_published", "keywords", "audience"],
  article_images: ["byte_size", "sha256", "width", "height"],
  article_working_drafts: ["sole_editor_id", "keywords", "related_slugs", "audience"],
  article_revisions: ["keywords", "related_slugs", "audience"],
};

// The search vector before 020, without the keywords.
const searchDocumentBefore020 = `setweight(to_tsvector('english', title), 'A') ||
  setweight(to_tsvector('english', summary), 'B') || setweight(to_tsvector('english', body_text), 'C')`;

/** Takes a fresh schema back to before the migrations, so they can be applied to it. */
async function dropMigratedObjects(client: Client) {
  await client.query(`DROP TABLE ${tablesAddedByMigrations.join(", ")}`);
  // Before 021, nothing followed renamed or deleted related guides.
  await client.query("DROP TRIGGER follow_renamed_related_guide ON articles");
  await client.query("DROP TRIGGER follow_deleted_related_guide ON articles");
  await client.query("DROP FUNCTION follow_related_guide_slug()");
  // Before 020, the search vector had no keywords, so they and their function can go.
  await client.query(`ALTER TABLE articles ALTER COLUMN search_document SET EXPRESSION AS (${searchDocumentBefore020})`);
  for (const [table, columns] of Object.entries(columnsAddedByMigrations)) {
    await client.query(`ALTER TABLE ${table} ${columns.map((column) => `DROP COLUMN ${column}`).join(", ")}`);
  }
  await client.query("DROP FUNCTION article_keywords_text(text[])");
  // Before 018, every image's bytes were in the row.
  await client.query("ALTER TABLE article_images ALTER COLUMN content SET NOT NULL");
  // Before 019, there were two roles.
  for (const table of ["admin_accounts", "admin_sessions"]) {
    await client.query(
      `ALTER TABLE ${table} DROP CONSTRAINT ${table}_role_check,
         ADD CONSTRAINT ${table}_role_check CHECK (role IN ('admin', 'editor'))`,
    );
  }
}

const sampleSlug = "cloud-dev-reset-password";
const sampleTopic = "cloud-dev-it";

describe("db/schema.sql and migrations", () => {
  it("apply to a fresh database in name order, with the expected objects", async () => {
    // db/Dockerfile relies on three-digit names sorting between 000-schema.sql and 999-content.sql, and
    // runs only *.sql files. There may be none, since db/schema.sql is the full schema.
    for (const name of readdirSync(migrationsDirectory)) {
      if (name !== "README.md" && !name.startsWith(".")) expect(name).toMatch(/^(?!000-|999-)\d{3}-[a-z0-9-]+\.sql$/);
    }

    const url = await freshDatabase([schemaFile, ...migrationFiles]);
    await withClient(url, async (client) => {
      const { rows: [objects] } = await client.query<Record<string, string | null>>(
        `SELECT to_regclass('public.article_revisions')::text AS revisions,
                to_regclass('public.search_no_result_clients')::text AS clients,
                to_regclass('public.articles_image_sources')::text AS "imageIndex",
                to_regclass('public.article_topic_memberships')::text AS memberships,
                to_regclass('public.article_feedback_daily')::text AS feedback,
                to_regclass('public.site_alerts')::text AS alerts,
                to_regclass('public.audit_events')::text AS audit,
                to_regclass('public.audit_events_recent')::text AS "auditRecent",
                to_regclass('public.audit_events_entity')::text AS "auditEntity",
                to_regclass('public.audit_events_actor')::text AS "auditActor",
                to_regclass('public.audit_events_slug_changes')::text AS "auditSlugChanges",
                to_regclass('public.articles_trash')::text AS "articlesTrash",
                to_regclass('public.article_review_requests')::text AS "reviewRequests",
                to_regclass('public.search_synonym_groups')::text AS synonyms,
                to_regclass('public.article_search')::text AS "searchIndex",
                to_regclass('public.article_related_guides')::text AS "relatedGuides",
                to_regclass('public.article_view_daily')::text AS views,
                to_regclass('public.article_view_daily_day')::text AS "viewsByDay",
                to_regclass('public.getting_started_groups')::text AS "gettingStarted",
                to_regclass('public.getting_started_items')::text AS "gettingStartedItems",
                to_regclass('public.getting_started_items_by_article')::text AS "gettingStartedByArticle"`,
      );
      expect(objects).toEqual({
        revisions: "article_revisions",
        clients: "search_no_result_clients",
        imageIndex: "articles_image_sources",
        memberships: "article_topic_memberships",
        feedback: "article_feedback_daily",
        alerts: "site_alerts",
        audit: "audit_events",
        auditRecent: "audit_events_recent",
        auditEntity: "audit_events_entity",
        auditActor: "audit_events_actor",
        auditSlugChanges: "audit_events_slug_changes",
        articlesTrash: "articles_trash",
        reviewRequests: "article_review_requests",
        synonyms: "search_synonym_groups",
        searchIndex: "article_search",
        relatedGuides: "article_related_guides",
        views: "article_view_daily",
        viewsByDay: "article_view_daily_day",
        gettingStarted: "getting_started_groups",
        gettingStartedItems: "getting_started_items",
        gettingStartedByArticle: "getting_started_items_by_article",
      });
      // The Students link is added once, by whichever of db/schema.sql and 023 runs first.
      const { rows: startGroups } = await client.query(
        "SELECT slug, title, intro, external_url, published, position FROM getting_started_groups ORDER BY id",
      );
      expect(startGroups).toEqual([{
        slug: "students", title: "Students", intro: "", external_url: "https://studentsupport.newhaven.edu/newstudent/", published: true, position: 1,
      }]);
      // The built-in synonym groups are added once, by whichever of db/schema.sql and 020 runs first.
      const { rows: synonymGroups } = await client.query("SELECT terms FROM search_synonym_groups ORDER BY id");
      expect(synonymGroups).toEqual([
        { terms: ["mfa", "2fa", "authenticator", "multifactor", "twofactor", "multi factor authentication", "two factor authentication"] },
        { terms: ["wifi", "wi-fi", "wireless", "wi fi"] },
      ]);

      // Student workers are a role, and a returned request has both its time and its note.
      const account = (role: string) => client.query(
        "INSERT INTO admin_accounts (tenant_id, object_id, display_name, role) VALUES (gen_random_uuid(), gen_random_uuid(), 'Sam', $1) RETURNING id",
        [role],
      );
      const { rows: [student] } = await account("student_worker");
      await expect(account("student")).rejects.toThrow(/admin_accounts_role_check/);
      await client.query(
        "INSERT INTO audit_events (actor_role, action, entity_type) VALUES ('student_worker', 'article.review_requested', 'article')",
      );
      await client.query("INSERT INTO topics (slug, title) VALUES ('review-topic', 'Review topic')");
      await client.query(
        `INSERT INTO articles (slug, title, topic_slug, body, body_text, published, updated)
         VALUES ('submitted', 'Title', 'review-topic', '{}'::jsonb, '', false, now())`,
      );
      await client.query("INSERT INTO article_review_requests (article_slug, submitted_by) VALUES ('submitted', $1)", [student.id]);
      await expect(client.query("UPDATE article_review_requests SET returned_at = now() WHERE article_slug = 'submitted'"))
        .rejects.toThrow(/article_review_requests_return_fields/);
      await expect(client.query(
        "UPDATE article_review_requests SET returned_at = now(), return_note = '  ' WHERE article_slug = 'submitted'",
      )).rejects.toThrow(/article_review_requests_return_note_check/);
      await client.query(
        "UPDATE article_review_requests SET returned_at = now(), return_note = 'Add a screenshot.' WHERE article_slug = 'submitted'",
      );
      // A renamed draft keeps its request.
      await client.query("UPDATE articles SET slug = 'renamed' WHERE slug = 'submitted'");
      const { rows: [moved] } = await client.query("SELECT article_slug FROM article_review_requests");
      expect(moved.article_slug).toBe("renamed");

      // The trash fields go together, and a trashed article can never be published.
      await client.query("INSERT INTO topics (slug, title) VALUES ('trash-topic', 'Trash topic')");
      const article = (slug: string, published: boolean, trash: string) => client.query(
        `INSERT INTO articles (slug, title, topic_slug, body, body_text, published, updated, deleted_at, deleted_by, was_published)
         SELECT $1, 'Title', 'trash-topic', '{}'::jsonb, '', $2, now(), deleted_at, deleted_by, was_published
         FROM (VALUES ${trash}) AS trash(deleted_at, deleted_by, was_published)`,
        [slug, published],
      );
      await article("live", true, "(NULL::timestamptz, NULL::uuid, NULL::boolean)");
      await article("trashed", false, "(now(), NULL::uuid, true)");
      await expect(article("public-trash", true, "(now(), NULL::uuid, true)")).rejects.toThrow(/articles_trash_not_published/);
      await expect(article("no-flag", false, "(now(), NULL::uuid, NULL::boolean)")).rejects.toThrow(/articles_trash_fields/);
      await expect(article("half", false, "(NULL::timestamptz, NULL::uuid, false)")).rejects.toThrow(/articles_trash_fields/);
      await expect(client.query("UPDATE articles SET published = true WHERE slug = 'trashed'"))
        .rejects.toThrow(/articles_trash_not_published/);
      await expect(client.query("UPDATE articles SET deleted_at = now(), was_published = true WHERE slug = 'live'"))
        .rejects.toThrow(/articles_trash_not_published/);
      await expect(client.query(
        "UPDATE articles SET deleted_by = (SELECT gen_random_uuid()) WHERE slug = 'live'",
      )).rejects.toThrow(/articles_trash_fields|articles_deleted_by_fkey/);

      // Action names have a fixed form, entity types a fixed list, and details are an object.
      const audit = (action: string, entityType = "article", details = "{}") => client.query(
        "INSERT INTO audit_events (action, entity_type, details) VALUES ($1, $2, $3::jsonb)", [action, entityType, details],
      );
      await audit("article.published");
      await audit("synonym.created", "synonym");
      await audit("getting_started.moved", "getting_started");
      await expect(audit("Article.Published")).rejects.toThrow(/audit_events_action_check/);
      await expect(audit("published")).rejects.toThrow(/audit_events_action_check/);
      await expect(audit("article.published", "page")).rejects.toThrow(/audit_events_entity_type_check/);
      await expect(audit("article.published", "article", "[]")).rejects.toThrow(/audit_events_details_check/);

      // A top-level topic has a NULL parent, never an empty one.
      await expect(client.query("INSERT INTO topics (slug, title, parent_slug) VALUES ('top', 'Top', '')"))
        .rejects.toThrow(/topics_parent_slug_not_empty/);
      await client.query("INSERT INTO topics (slug, title) VALUES ('top', 'Top')");
      await expect(client.query("UPDATE topics SET parent_slug = '' WHERE slug = 'top'"))
        .rejects.toThrow(/topics_parent_slug_not_empty/);
    });
  });

  it("bring a database from before the migrations to the same schema as db/schema.sql", async () => {
    const fresh = await freshDatabase([schemaFile, ...migrationFiles]);
    const upgraded = await freshDatabase([schemaFile]);
    const expected = await withClient(fresh, schemaSnapshot);
    const actual = await withClient(upgraded, async (client) => {
      await dropMigratedObjects(client);
      const { rows: [before] } = await client.query<{ trash: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM information_schema.columns WHERE table_name = 'articles' AND column_name = 'deleted_at'
         ) AS trash`,
      );
      expect(before.trash).toBe(false);
      for (const file of migrationFiles) await applySqlFile(client, file);
      return schemaSnapshot(client);
    });
    expect(actual).toEqual(expected);
  });

  it("fill in the size and checksum of images already in the database, and let their bytes move out", async () => {
    const upgraded = await freshDatabase([schemaFile]);
    await withClient(upgraded, async (client) => {
      await dropMigratedObjects(client);
      const { rows: [{ id }] } = await client.query<{ id: string }>(
        "INSERT INTO article_images (content_type, content) VALUES ('image/png', '\\x89504e470d0a1a0a'::bytea) RETURNING id::text",
      );
      for (const file of migrationFiles) await applySqlFile(client, file);
      // Running it again leaves the filled-in values alone.
      await applySqlFile(client, migrationFiles.find((file) => file.endsWith("018-article-image-files.sql"))!);

      const { rows: [row] } = await client.query(
        "SELECT byte_size, encode(sha256, 'hex') AS sha256, width, height FROM article_images WHERE id = $1",
        [id],
      );
      expect(row).toEqual({
        byte_size: 8,
        sha256: "4c4b6a3be1314ab86138bef4314dde022e600960d8689a2c8f8631802d20dab6",
        width: null,
        height: null,
      });
      await client.query("UPDATE article_images SET content = NULL WHERE id = $1", [id]);
      await expect(client.query("INSERT INTO article_images (content_type) VALUES ('image/png')"))
        .rejects.toThrow(/article_images_bytes_known/);
      await expect(client.query(
        "INSERT INTO article_images (content_type, byte_size, sha256) VALUES ('image/png', 8, '\\x00'::bytea)",
      )).rejects.toThrow(/article_images_sha256_check/);
    });
  });

  it("add distinct_clients to an article_feedback_daily made by an earlier draft of 014, keeping its counts", async () => {
    const fresh = await freshDatabase([schemaFile, ...migrationFiles]);
    const upgraded = await freshDatabase([schemaFile, seedFile]);
    const expected = await withClient(fresh, schemaSnapshot);
    const actual = await withClient(upgraded, async (client) => {
      await client.query("DROP TABLE article_feedback_daily");
      await client.query(
        `CREATE TABLE article_feedback_daily (
           article_slug text NOT NULL REFERENCES articles(slug) ON UPDATE CASCADE ON DELETE CASCADE,
           day date NOT NULL,
           helpful integer NOT NULL DEFAULT 0 CHECK (helpful >= 0),
           not_helpful integer NOT NULL DEFAULT 0 CHECK (not_helpful >= 0),
           outdated integer NOT NULL DEFAULT 0 CHECK (outdated >= 0),
           steps_failed integer NOT NULL DEFAULT 0 CHECK (steps_failed >= 0),
           hard_to_follow integer NOT NULL DEFAULT 0 CHECK (hard_to_follow >= 0),
           not_what_i_needed integer NOT NULL DEFAULT 0 CHECK (not_what_i_needed >= 0),
           PRIMARY KEY (article_slug, day),
           CONSTRAINT article_feedback_daily_reasons_within_not_helpful
               CHECK (outdated + steps_failed + hard_to_follow + not_what_i_needed <= not_helpful)
         )`,
      );
      await client.query(
        "INSERT INTO article_feedback_daily (article_slug, day, helpful, not_helpful) VALUES ($1, DATE '2026-12-01', 3, 1)",
        [sampleSlug],
      );
      for (const file of migrationFiles) await applySqlFile(client, file);
      const { rows } = await client.query("SELECT helpful, not_helpful, distinct_clients FROM article_feedback_daily");
      expect(rows).toEqual([{ helpful: 3, not_helpful: 1, distinct_clients: 0 }]);
      return schemaSnapshot(client);
    });
    expect(actual).toEqual(expected);
  });

  it("add keywords to a database with articles, rebuilding its search vector and index, and add the synonym groups once", async () => {
    const upgraded = await freshDatabase([schemaFile]);
    await withClient(upgraded, async (client) => {
      await dropMigratedObjects(client);
      for (const file of migrationFiles.filter((name) => !name.endsWith("020-article-keywords.sql"))) await applySqlFile(client, file);
      await applySqlFile(client, seedFile);
      await client.query("UPDATE articles SET published = true WHERE slug = $1", [sampleSlug]);
      const migration = migrationFiles.find((file) => file.endsWith("020-article-keywords.sql"))!;
      await applySqlFile(client, migration);

      // Existing rows get no keywords and are still found as before.
      const { rows: [article] } = await client.query(
        "SELECT keywords, search_document @@ websearch_to_tsquery('english', 'password') AS found FROM articles WHERE slug = $1",
        [sampleSlug],
      );
      expect(article).toEqual({ keywords: [], found: true });
      const { rows: indexes } = await client.query(
        "SELECT indexdef FROM pg_indexes WHERE indexname = 'article_search'",
      );
      expect(indexes).toEqual([{ indexdef: expect.stringMatching(/USING gin \(search_document\) WHERE published/) }]);

      // A keyword makes the article findable by it, at the title's weight.
      const term = "zqkeywordonly";
      await client.query("UPDATE articles SET keywords = ARRAY[$2] WHERE slug = $1", [sampleSlug, term]);
      const { rows: [match] } = await client.query(
        `SELECT search_document @@ websearch_to_tsquery('english', $2) AS found,
                ts_filter(search_document, '{a}') @@ websearch_to_tsquery('english', $2) AS weighted
         FROM articles WHERE slug = $1`,
        [sampleSlug, term],
      );
      expect(match).toEqual({ found: true, weighted: true });

      // Running it again leaves the rewritten rows and an administrator's synonym changes alone.
      await client.query("DELETE FROM search_synonym_groups WHERE 'wifi' = ANY(terms)");
      const { rows: [before] } = await client.query("SELECT xmin::text FROM articles WHERE slug = $1", [sampleSlug]);
      await applySqlFile(client, migration);
      const { rows: [after] } = await client.query("SELECT xmin::text FROM articles WHERE slug = $1", [sampleSlug]);
      expect(after).toEqual(before);
      const { rows: groups } = await client.query("SELECT terms FROM search_synonym_groups ORDER BY id");
      expect(groups).toEqual([
        { terms: ["mfa", "2fa", "authenticator", "multifactor", "twofactor", "multi factor authentication", "two factor authentication"] },
      ]);
    });
  });

  it("add related guides to a database with content, following renamed and deleted guides", async () => {
    const upgraded = await freshDatabase([schemaFile]);
    await withClient(upgraded, async (client) => {
      await dropMigratedObjects(client);
      for (const file of migrationFiles.filter((name) => !name.endsWith("021-related-guides.sql"))) await applySqlFile(client, file);
      await applySqlFile(client, seedFile);
      await client.query(
        `INSERT INTO articles (slug, title, topic_slug, body, body_text, published, updated)
         VALUES ('other', 'Other', $1, '{}'::jsonb, '', true, now())`,
        [sampleTopic],
      );
      await client.query(
        `INSERT INTO article_working_drafts (article_slug, slug, title, summary, topic_slug, topic_slugs, body, body_text, updated)
         SELECT slug, slug, title, summary, topic_slug, ARRAY[topic_slug], body, body_text, now() FROM articles WHERE slug = $1`,
        [sampleSlug],
      );
      const migration = migrationFiles.find((file) => file.endsWith("021-related-guides.sql"))!;
      await applySqlFile(client, migration);

      // Existing drafts and revisions start with none.
      const { rows: [draft] } = await client.query("SELECT related_slugs FROM article_working_drafts WHERE article_slug = $1", [sampleSlug]);
      expect(draft.related_slugs).toEqual([]);

      // Up to five, never the article itself, each once and in a distinct place.
      const pick = (article: string, related: string, position: number) => client.query(
        "INSERT INTO article_related_guides (article_slug, related_slug, position) VALUES ($1, $2, $3)", [article, related, position],
      );
      await pick(sampleSlug, "other", 1);
      await expect(pick(sampleSlug, sampleSlug, 2)).rejects.toThrow(/article_related_guides_not_self/);
      await expect(pick("other", sampleSlug, 6)).rejects.toThrow(/article_related_guides_position_check/);
      await expect(pick(sampleSlug, "other", 2)).rejects.toThrow(/article_related_guides_pkey/);
      await expect(client.query(
        "UPDATE article_working_drafts SET related_slugs = ARRAY['a', 'b', 'c', 'd', 'e', 'f'] WHERE article_slug = $1", [sampleSlug],
      )).rejects.toThrow(/article_working_drafts_related_slugs_check/);
      await client.query("UPDATE article_working_drafts SET related_slugs = ARRAY['other'] WHERE article_slug = $1", [sampleSlug]);
      await client.query(
        `INSERT INTO article_revisions (article_slug, slug, title, summary, topic_slug, topic_slugs, body, body_text,
                                        published, kind, related_slugs)
         SELECT slug, slug, title, summary, topic_slug, ARRAY[topic_slug], body, body_text, published, 'draft', ARRAY['other']
         FROM articles WHERE slug = $1`,
        [sampleSlug],
      );

      // A renamed guide is followed everywhere: the live picks by their foreign key, drafts and
      // revisions by the trigger.
      await client.query("UPDATE articles SET slug = 'renamed' WHERE slug = 'other'");
      const related = async () => (await client.query(
        `SELECT (SELECT array_agg(related_slug) FROM article_related_guides) AS live,
                (SELECT related_slugs FROM article_working_drafts WHERE article_slug = $1) AS draft,
                (SELECT related_slugs FROM article_revisions WHERE article_slug = $1) AS revision`,
        [sampleSlug],
      )).rows[0];
      expect(await related()).toEqual({ live: ["renamed"], draft: ["renamed"], revision: ["renamed"] });

      // A guide deleted for good is taken out, so its slug can't come to mean another article.
      await client.query("DELETE FROM articles WHERE slug = 'renamed'");
      expect(await related()).toEqual({ live: null, draft: [], revision: [] });
    });
  });

  it("add getting started groups with the Students link once, and the audit entity type for them", async () => {
    const upgraded = await freshDatabase([schemaFile]);
    await withClient(upgraded, async (client) => {
      await dropMigratedObjects(client);
      for (const file of migrationFiles.filter((name) => !name.endsWith("023-getting-started.sql"))) await applySqlFile(client, file);
      await applySqlFile(client, seedFile);
      await expect(client.query("INSERT INTO audit_events (action, entity_type) VALUES ('getting_started.moved', 'getting_started')"))
        .rejects.toThrow(/audit_events_entity_type_check/);
      const migration = migrationFiles.find((file) => file.endsWith("023-getting-started.sql"))!;
      await applySqlFile(client, migration);

      const groups = async () => (await client.query("SELECT slug, external_url, published FROM getting_started_groups ORDER BY id")).rows;
      expect(await groups()).toEqual([{ slug: "students", external_url: "https://studentsupport.newhaven.edu/newstudent/", published: true }]);
      await client.query("INSERT INTO audit_events (action, entity_type) VALUES ('getting_started.moved', 'getting_started')");

      // Links are https:// only, slugs are URL-safe, and a page lists up to 30 guides, each once.
      const group = (slug: string, url: string | null) => client.query(
        "INSERT INTO getting_started_groups (slug, title, external_url, position) VALUES ($1, 'Title', $2, 2) RETURNING id",
        [slug, url],
      );
      await expect(group("http-link", "http://example.edu/")).rejects.toThrow(/getting_started_groups_external_url_check/);
      await expect(group("Bad Slug", null)).rejects.toThrow(/getting_started_groups_slug_check/);
      await expect(group("students", null)).rejects.toThrow(/getting_started_groups_slug_key/);
      const { rows: [page] } = await group("faculty-and-staff", null);
      const item = (slug: string, position: number) => client.query(
        "INSERT INTO getting_started_items (group_id, article_slug, position) VALUES ($1, $2, $3)", [page.id, slug, position],
      );
      await item(sampleSlug, 1);
      await expect(item(sampleSlug, 2)).rejects.toThrow(/getting_started_items_pkey/);
      await expect(item(sampleSlug, 31)).rejects.toThrow(/getting_started_items_position_check/);
      await client.query("UPDATE articles SET slug = 'renamed-guide' WHERE slug = $1", [sampleSlug]);
      expect((await client.query("SELECT article_slug FROM getting_started_items")).rows).toEqual([{ article_slug: "renamed-guide" }]);

      // Running it again doesn't bring back a link an administrator deleted.
      await client.query("DELETE FROM getting_started_groups WHERE slug = 'students'");
      await applySqlFile(client, migration);
      expect((await groups()).map(({ slug }) => slug)).toEqual(["faculty-and-staff"]);
    });
  });

  it("add audiences to a database with content: everything for everyone, and only the three values", async () => {
    const upgraded = await freshDatabase([schemaFile]);
    await withClient(upgraded, async (client) => {
      await dropMigratedObjects(client);
      const migration = migrationFiles.find((file) => file.endsWith("024-article-audience.sql"))!;
      for (const file of migrationFiles.filter((name) => name !== migration)) await applySqlFile(client, file);
      await applySqlFile(client, seedFile);
      await client.query(
        `INSERT INTO article_working_drafts (article_slug, slug, title, summary, topic_slug, topic_slugs, body, body_text, updated)
         SELECT slug, slug, title, summary, topic_slug, ARRAY[topic_slug], body, body_text, now() FROM articles WHERE slug = $1`,
        [sampleSlug],
      );
      await client.query(
        `INSERT INTO article_revisions (article_slug, slug, title, summary, topic_slug, topic_slugs, body, body_text, published, kind)
         SELECT slug, slug, title, summary, topic_slug, ARRAY[topic_slug], body, body_text, published, 'published'
         FROM articles WHERE slug = $1`,
        [sampleSlug],
      );
      await applySqlFile(client, migration);

      // Existing articles, drafts and revisions are for everyone, as they were before labels.
      const audiences = async () => (await client.query(
        `SELECT (SELECT audience FROM articles WHERE slug = $1) AS article,
                (SELECT audience FROM article_working_drafts WHERE article_slug = $1) AS draft,
                (SELECT audience FROM article_revisions WHERE article_slug = $1) AS revision`,
        [sampleSlug],
      )).rows[0];
      expect(await audiences()).toEqual({ article: "everyone", draft: "everyone", revision: "everyone" });

      // Only the three values, never empty.
      for (const table of ["articles", "article_working_drafts", "article_revisions"]) {
        const key = table === "articles" ? "slug" : "article_slug";
        await expect(client.query(`UPDATE ${table} SET audience = 'staff' WHERE ${key} = $1`, [sampleSlug]))
          .rejects.toThrow(new RegExp(`${table}_audience_check`));
        await expect(client.query(`UPDATE ${table} SET audience = NULL WHERE ${key} = $1`, [sampleSlug]))
          .rejects.toThrow(/null value/);
      }
      await client.query("UPDATE articles SET audience = 'students' WHERE slug = $1", [sampleSlug]);
      await client.query("UPDATE article_working_drafts SET audience = 'faculty_staff' WHERE article_slug = $1", [sampleSlug]);

      // Running it again keeps the labels editors set.
      await applySqlFile(client, migration);
      expect(await audiences()).toEqual({ article: "students", draft: "faculty_staff", revision: "everyone" });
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
      await client.query(
        `INSERT INTO article_review_requests (article_slug, returned_at, return_note)
         VALUES ($1, statement_timestamp(), 'Add a screenshot.')`,
        [sampleSlug],
      );
      await client.query(
        `INSERT INTO audit_events (actor_name, actor_role, action, entity_type, entity_id, entity_label, details)
         VALUES ('Pat Editor', 'editor', 'article.draft_saved', 'article', $1, 'A retitled draft', '{"changed": ["title"]}')`,
        [sampleSlug],
      );
      // Keywords, and synonym groups as an administrator left them: one built-in group deleted, the
      // other changed, and one added. Running the files again mustn't bring the deleted one back.
      await client.query("UPDATE articles SET keywords = ARRAY['GlobalProtect', 'remote access'] WHERE slug = $1", [sampleSlug]);
      await client.query("UPDATE article_working_drafts SET keywords = ARRAY['GlobalProtect'] WHERE article_slug = $1", [sampleSlug]);
      await client.query("DELETE FROM search_synonym_groups WHERE 'mfa' = ANY(terms)");
      await client.query("UPDATE search_synonym_groups SET terms = terms || 'wlan'::text WHERE 'wifi' = ANY(terms)");
      await client.query("INSERT INTO search_synonym_groups (terms) VALUES (ARRAY['printer', 'printing'])");
      // A related guide, live and in the draft.
      await client.query(
        `INSERT INTO articles (slug, title, topic_slug, body, body_text, published, updated)
         VALUES ('related-guide', 'Related', $1, '{}'::jsonb, '', true, now())`,
        [sampleTopic],
      );
      await client.query("INSERT INTO article_related_guides (article_slug, related_slug, position) VALUES ($1, 'related-guide', 1)", [sampleSlug]);
      await client.query("UPDATE article_working_drafts SET related_slugs = ARRAY['related-guide'] WHERE article_slug = $1", [sampleSlug]);
      // Audience labels on the article and its draft.
      await client.query("UPDATE articles SET audience = 'students' WHERE slug = $1", [sampleSlug]);
      await client.query("UPDATE article_working_drafts SET audience = 'faculty_staff' WHERE article_slug = $1", [sampleSlug]);

      const content = async () => {
        const rows = async (table: string, order: string) =>
          // xmin changes if a row is rewritten, even with the same values.
          (await client.query(`SELECT t.xmin::text AS xmin, to_jsonb(t) AS row FROM ${table} t ORDER BY ${order}`)).rows;
        return {
          articles: await rows("articles", "slug"),
          articleTopics: await rows("article_topics", "article_slug, topic_slug"),
          revisions: await rows("article_revisions", "id"),
          workingDrafts: await rows("article_working_drafts", "article_slug"),
          redirects: await rows("article_slug_redirects", "old_slug"),
          topics: await rows("topics", "slug"),
          audit: await rows("audit_events", "id"),
          reviewRequests: await rows("article_review_requests", "article_slug"),
          synonyms: await rows("search_synonym_groups", "id"),
          relatedGuides: await rows("article_related_guides", "article_slug, position"),
        };
      };
      const before = { schema: await schemaSnapshot(client), content: await content() };
      expect(before.content.articles).toHaveLength(2);
      expect(before.content.relatedGuides).toHaveLength(1);
      expect(before.content.articleTopics).toHaveLength(2);
      expect(before.content.revisions).toHaveLength(1);
      expect(before.content.workingDrafts).toHaveLength(1);
      expect(before.content.redirects).toHaveLength(1);
      expect(before.content.topics).toHaveLength(2);
      expect(before.content.audit).toHaveLength(1);
      expect(before.content.reviewRequests).toHaveLength(1);
      expect(before.content.synonyms).toHaveLength(2);

      for (const file of [schemaFile, ...migrationFiles]) await applySqlFile(client, file);
      expect({ schema: await schemaSnapshot(client), content: await content() }).toEqual(before);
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

describe("db/prod-seed.sql", () => {
  it("runs on a fresh database and leaves the knowledge base empty", async () => {
    const url = await freshDatabase([schemaFile, ...migrationFiles, prodSeedFile]);
    await withClient(url, async (client) => {
      expect(await count(client, "SELECT count(*) FROM topics")).toBe(0);
      expect(await count(client, "SELECT count(*) FROM articles")).toBe(0);
    });
  });
});
