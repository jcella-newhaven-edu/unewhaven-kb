import { randomUUID } from "node:crypto";
import type { JSONContent } from "@tiptap/core";
import { Client } from "pg";
import { beforeEach, describe, expect, it } from "vitest";
import { deleteOrphansQuery, orphanCandidatesQuery, removeOrphanedImages } from "@/lib/admin/image-cleanup";
import { lockArticleImages } from "@/lib/admin/image-references";
import { queryRows, withTransaction } from "@/lib/postgres";
import { createArticle, createEditor, createTopic } from "./fixtures";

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
  it("gives way to an import's table lock after about 2 seconds", async () => {
    // A content import locks article_images. Cleanup should fail fast, not wait the pool's 10s.
    const importer = new Client({ connectionString: process.env.DATABASE_URL });
    await importer.connect();
    try {
      await importer.query("BEGIN");
      await importer.query("LOCK TABLE article_images IN SHARE ROW EXCLUSIVE MODE");
      const started = performance.now();
      await expect(removeOrphanedImages()).rejects.toMatchObject({ code: "55P03" });
      const waited = performance.now() - started;
      expect(waited).toBeGreaterThan(1_500);
      expect(waited).toBeLessThan(8_000);
    } finally {
      await importer.query("ROLLBACK").catch(() => {});
      await importer.end();
    }
  }, 15_000);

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

  it("can use the image-source indexes from db/schema.sql for each reference check", async () => {
    await createImage();
    const plan = await withTransaction(async (client) => {
      // With so few rows the planner would scan; take that option away to see whether the indexes apply.
      await client.query("SET LOCAL enable_seqscan = off");
      const plans = [];
      for (const [query, values] of [[orphanCandidatesQuery, []], [deleteOrphansQuery, [[randomUUID()]]]] as const) {
        const { rows } = await client.query<{ "QUERY PLAN": string }>(`EXPLAIN ${query}`, [...values]);
        plans.push(rows.map((row) => row["QUERY PLAN"]).join("\n"));
      }
      return plans;
    });
    for (const index of ["articles_image_sources", "article_working_drafts_image_sources", "article_revisions_image_sources"]) {
      expect(plan[0]).toContain(index);
      expect(plan[1]).toContain(index);
    }
  });
});

describe("image references in a save", () => {
  it("reports the uploads a body uses that no longer exist", async () => {
    const kept = await createImage("1 hour");
    const removed = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
    const body: JSONContent = {
      type: "doc",
      content: [
        ...bodyWithImage(kept).content ?? [],
        ...bodyWithImage(removed).content ?? [],
        { type: "image", attrs: { src: "https://example.com/a.png", alt: "External" } },
      ],
    };
    expect(await withTransaction((client) => lockArticleImages(client, body))).toEqual([removed]);
    const twice: JSONContent = { type: "doc", content: [...bodyWithImage(kept).content ?? [], ...bodyWithImage(kept).content ?? []] };
    expect(await withTransaction((client) => lockArticleImages(client, twice))).toEqual([]);
    expect(await withTransaction((client) => lockArticleImages(client, { type: "doc", content: [] }))).toEqual([]);
  });

  it("keeps an image that a save in progress has locked, even though no committed row uses it yet", async () => {
    // A day-old upload, saved for the first time from an editor tab that stayed open.
    const image = await createImage("25 hours");
    const { slug } = await createArticle({ published: false });
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let locked!: () => void;
    const isLocked = new Promise<void>((resolve) => { locked = resolve; });

    const save = withTransaction(async (client) => {
      const missing = await lockArticleImages(client, bodyWithImage(image));
      await client.query("UPDATE articles SET body = $2::jsonb WHERE slug = $1", [slug, JSON.stringify(bodyWithImage(image))]);
      locked();
      await released;
      return missing;
    });
    await isLocked;
    try {
      // Cleanup can't see the uncommitted body, but it skips the locked image instead of deleting it.
      expect(await removeOrphanedImages()).toBe(0);
    } finally {
      release();
    }
    expect(await save).toEqual([]);
    expect(await remainingImages()).toContain(image);
    expect(await removeOrphanedImages()).toBe(0);
  });

  it("keeps an image that a save committed after cleanup chose it but before cleanup locked it", async () => {
    const image = await createImage("25 hours");
    const { slug } = await createArticle({ published: false });
    const cleanup = new Client({ connectionString: process.env.DATABASE_URL });
    await cleanup.connect();
    try {
      await cleanup.query("BEGIN ISOLATION LEVEL READ COMMITTED");
      const { rows } = await cleanup.query<{ id: string }>(orphanCandidatesQuery);
      expect(rows).toEqual([{ id: image }]);
      // A save that read the image before cleanup locked it commits now: the old single statement
      // still worked from a snapshot without this body and deleted the image.
      await queryRows("UPDATE articles SET body = $2::jsonb WHERE slug = $1", [slug, JSON.stringify(bodyWithImage(image))]);
      expect((await cleanup.query(deleteOrphansQuery, [[image]])).rowCount).toBe(0);
      await cleanup.query("COMMIT");
    } finally {
      await cleanup.query("ROLLBACK").catch(() => {});
      await cleanup.end();
    }
    expect(await remainingImages()).toContain(image);
  });

  it("reports an image that cleanup deletes while the save waits for it", async () => {
    const image = await createImage("25 hours");
    const cleanup = new Client({ connectionString: process.env.DATABASE_URL });
    await cleanup.connect();
    try {
      await cleanup.query("BEGIN");
      const { rows } = await cleanup.query<{ id: string }>(orphanCandidatesQuery);
      expect((await cleanup.query(deleteOrphansQuery, [rows.map(({ id }) => id)])).rowCount).toBe(1);
      // The save blocks on cleanup's row lock, then finds the image gone.
      const save = withTransaction((client) => lockArticleImages(client, bodyWithImage(image)));
      await new Promise((resolve) => setTimeout(resolve, 200));
      await cleanup.query("COMMIT");
      expect(await save).toEqual([image]);
    } finally {
      await cleanup.query("ROLLBACK").catch(() => {});
      await cleanup.end();
    }
  });
});
