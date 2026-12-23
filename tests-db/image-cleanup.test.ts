import { readFileSync } from "node:fs";
import type { JSONContent } from "@tiptap/core";
import { beforeEach, describe, expect, it } from "vitest";
import { queryRows, withTransaction } from "@/lib/postgres";
import { createArticle, createEditor, createTopic } from "./fixtures";

// removeOrphanedImages() lives in a route file, which may export only route handlers and segment
// config, so the test can't import it. Instead it runs the route's own SQL, read from its source:
// a change to the query is tested as written, and a change to its shape fails here loudly.
const routeFile = new URL("../app/api/admin/article-images/route.ts", import.meta.url);
const routeSource = readFileSync(routeFile, "utf8");
const referencedByTemplate = /function referencedBy\(table: string\) \{\s*return `([^`]*)`;/.exec(routeSource)?.[1];
const cleanupTemplate = /async function removeOrphanedImages\(\)[\s\S]*?client\.query\(\s*`(DELETE FROM article_images[^`]*)`/
  .exec(routeSource)?.[1];
const cleanupSettings = [...routeSource.matchAll(/client\.query\("(SET LOCAL [^"]*)"\)/g)].map(([, statement]) => statement);

function cleanupSql() {
  if (!referencedByTemplate || !cleanupTemplate) {
    throw new Error("Could not find the image cleanup query in app/api/admin/article-images/route.ts. Update this test.");
  }
  const sql = cleanupTemplate.replace(
    /\$\{referencedBy\("(\w+)"\)\}/g,
    (_, table: string) => referencedByTemplate.replaceAll("${table}", table),
  );
  if (sql.includes("${")) throw new Error(`Unexpected interpolation left in the image cleanup query:\n${sql}`);
  return sql;
}

/** One run of the route's cleanup transaction. Returns how many images it removed. */
async function removeOrphanedImages() {
  return withTransaction(async (client) => {
    for (const statement of cleanupSettings) await client.query(statement);
    const { rowCount } = await client.query(cleanupSql());
    return rowCount ?? 0;
  });
}

async function createImage(age = "25 hours") {
  const [{ id }] = await queryRows<{ id: string }>(
    `INSERT INTO article_images (content_type, content, created_at)
     VALUES ('image/png', '\\x89504e47'::bytea, statement_timestamp() - $1::interval) RETURNING id::text`,
    [age],
  );
  return id;
}

async function remainingImages() {
  const rows = await queryRows<{ id: string }>("SELECT id::text FROM article_images");
  return new Set(rows.map(({ id }) => id));
}

/** A body with the image nested inside a list, as the editor can produce. */
function bodyWithImage(id: string): JSONContent {
  return {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "Steps" }] },
      {
        type: "bulletList",
        content: [{
          type: "listItem",
          content: [{ type: "image", attrs: { src: `/api/article-images/${id}`, alt: "Screenshot" } }],
        }],
      },
    ],
  };
}

beforeEach(async () => {
  // Cleanup acts on the whole table, so each test starts without images.
  await queryRows("TRUNCATE article_images");
});

describe("unused image cleanup", () => {
  it("reads the route's query and its own time limits", () => {
    expect(cleanupSql()).toMatch(/created_at < now\(\) - interval '24 hours'/);
    expect(cleanupSettings).toEqual(["SET LOCAL lock_timeout = '2s'", "SET LOCAL statement_timeout = '15s'"]);
  });

  it("removes day-old images that nothing references", async () => {
    const orphan = await createImage("25 hours");
    expect(await removeOrphanedImages()).toBe(1);
    expect(await remainingImages()).not.toContain(orphan);
  });

  it("keeps images younger than a day", async () => {
    const recent = await createImage("23 hours");
    expect(await removeOrphanedImages()).toBe(0);
    expect(await remainingImages()).toContain(recent);
  });

  it("keeps images used by a published article, a draft article, a working draft, or any revision", async () => {
    const editor = await createEditor();
    const [inPublished, inDraft, inWorkingDraft, inRevision, unused] = [
      await createImage(), await createImage(), await createImage(), await createImage(), await createImage(),
    ];
    await createArticle({ published: true, body: bodyWithImage(inPublished) });
    await createArticle({ published: false, body: bodyWithImage(inDraft) });

    const { slug, topicSlug } = await createArticle({ published: true });
    await queryRows(
      `INSERT INTO article_working_drafts
         (article_slug, slug, title, summary, topic_slug, topic_slugs, body, body_text, updated, last_editor_id)
       VALUES ($1, $1, 'Draft', '', $2, ARRAY[$2], $3::jsonb, '', statement_timestamp(), $4)`,
      [slug, topicSlug, JSON.stringify(bodyWithImage(inWorkingDraft)), editor],
    );
    // Only an old revision still shows this one; the article itself no longer does.
    const topic = await createTopic();
    const { slug: revised } = await createArticle({ topicSlug: topic });
    await queryRows(
      `INSERT INTO article_revisions
         (article_slug, slug, title, summary, topic_slug, topic_slugs, body, body_text, published, kind, editor_id)
       VALUES ($1, $1, 'Old', '', $2, ARRAY[$2], $3::jsonb, '', false, 'draft', $4)`,
      [revised, topic, JSON.stringify(bodyWithImage(inRevision)), editor],
    );

    expect(await removeOrphanedImages()).toBe(1);
    const remaining = await remainingImages();
    expect(remaining).toEqual(new Set([inPublished, inDraft, inWorkingDraft, inRevision]));
    expect(remaining).not.toContain(unused);
  });

  it("does not treat a matching src outside an image node as a reference", async () => {
    const id = await createImage();
    await createArticle({
      body: {
        type: "doc",
        content: [{
          type: "paragraph",
          content: [{ type: "text", text: "link", marks: [{ type: "link", attrs: { href: `/api/article-images/${id}`, src: `/api/article-images/${id}` } }] }],
        }],
      },
    });
    expect(await removeOrphanedImages()).toBe(1);
  });

  it("removes at most 100 images a run, oldest first", async () => {
    await queryRows(
      `INSERT INTO article_images (content_type, content, created_at)
       SELECT 'image/png', '\\x89504e47'::bytea, statement_timestamp() - interval '2 days' + n * interval '1 minute'
       FROM generate_series(1, 105) AS n`,
    );
    const [{ newest }] = await queryRows<{ newest: string[] }>(
      "SELECT array_agg(id::text ORDER BY created_at DESC) AS newest FROM (SELECT * FROM article_images ORDER BY created_at DESC LIMIT 5) recent",
    );

    expect(await removeOrphanedImages()).toBe(100);
    expect(await remainingImages()).toEqual(new Set(newest));
    expect(await removeOrphanedImages()).toBe(5);
  });

  it("can use the image-source indexes from migration 008 for each reference check", async () => {
    await createImage();
    const plan = await withTransaction(async (client) => {
      // With so few rows the planner would scan; take that option away to see whether the indexes apply.
      await client.query("SET LOCAL enable_seqscan = off");
      const { rows } = await client.query<{ "QUERY PLAN": string }>(`EXPLAIN ${cleanupSql()}`);
      return rows.map((row) => row["QUERY PLAN"]).join("\n");
    });
    for (const index of ["articles_image_sources", "article_working_drafts_image_sources", "article_revisions_image_sources"]) {
      expect(plan).toContain(index);
    }
  });
});
