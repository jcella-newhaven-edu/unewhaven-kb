import type { JSONContent } from "@tiptap/core";
import { Client } from "pg";
import { describe, expect, it } from "vitest";
import { exportContentTransfer } from "@/lib/admin/content-transfer-export";
import { articleImageLookupQuery } from "@/lib/article-media-server";
import { queryRows } from "@/lib/postgres";
import { createArticle, createTopic } from "./fixtures";

async function createImage() {
  const [{ id }] = await queryRows<{ id: string }>(
    "INSERT INTO article_images (content_type, content) VALUES ('image/png', '\\x89504e47'::bytea) RETURNING id::text",
  );
  return id;
}

function bodyWithImage(src: string): JSONContent {
  return {
    type: "doc",
    content: [{ type: "articleAlert", content: [{ type: "image", attrs: { src, alt: "Screenshot" } }] }],
  };
}

async function lookUp(id: string, notModified = false) {
  const [row] = await queryRows<{ published: boolean; content: Buffer | null }>(articleImageLookupQuery, [id, notModified]);
  return row && { published: row.published, hasContent: row.content !== null };
}

describe("public image lookup", () => {
  it("treats an image as public only while a published article shows it", async () => {
    const [published, draftOnly, linkedOnly, unused] = [await createImage(), await createImage(), await createImage(), await createImage()];
    await createArticle({ published: true, body: bodyWithImage(`/api/article-images/${published}`) });
    await createArticle({ published: false, body: bodyWithImage(`/api/article-images/${draftOnly}`) });
    await createArticle({
      published: true,
      body: {
        type: "doc",
        content: [{
          type: "paragraph",
          content: [{ type: "text", text: "link", marks: [{ type: "link", attrs: { href: `/api/article-images/${linkedOnly}` } }] }],
        }],
      },
    });

    expect(await lookUp(published)).toEqual({ published: true, hasContent: true });
    expect(await lookUp(published, true)).toEqual({ published: true, hasContent: false });
    expect(await lookUp(draftOnly)).toEqual({ published: false, hasContent: false });
    expect(await lookUp(linkedOnly)).toEqual({ published: false, hasContent: false });
    expect(await lookUp(unused)).toEqual({ published: false, hasContent: false });
    expect(await lookUp("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee")).toBeUndefined();
  });

  it("uses the image-source index from migration 008 instead of reading every published body", async () => {
    const id = await createImage();
    const topicSlug = await createTopic();
    const client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    try {
      // A knowledge base of a realistic size, rolled back afterwards, so the planner has real statistics.
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO articles (slug, title, summary, topic_slug, body, body_text, published, updated)
         SELECT 'image-plan-' || n, 'Title', '', $1, jsonb_build_object('type', 'doc', 'content', jsonb_build_array(
                  jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(
                    jsonb_build_object('type', 'text', 'text', repeat('word ', 200)))),
                  jsonb_build_object('type', 'image', 'attrs', jsonb_build_object(
                    'src', '/api/article-images/' || gen_random_uuid(), 'alt', 'Screenshot')))),
                'Body', true, statement_timestamp()
         FROM generate_series(1, 1000) AS n`,
        [topicSlug],
      );
      await client.query("ANALYZE articles");
      const { rows } = await client.query<{ "QUERY PLAN": string }>(`EXPLAIN ${articleImageLookupQuery}`, [id, false]);
      const plan = rows.map((row) => row["QUERY PLAN"]).join("\n");
      expect(plan).toContain("Bitmap Index Scan on articles_image_sources");
      expect(plan).not.toContain("Seq Scan on articles");
    } finally {
      await client.query("ROLLBACK").catch(() => {});
      await client.end();
    }
  });

  it("no longer has migration 003's whole-body index, which nothing could use", async () => {
    const [row] = await queryRows<{ index: string | null }>(
      "SELECT to_regclass('public.articles_published_image_paths')::text AS index",
    );
    expect(row.index).toBeNull();
  });
});

describe("export with a missing upload", () => {
  it("names the articles that use the missing image", async () => {
    const topicSlug = await createTopic();
    const missing = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
    const present = await createImage();
    const { slug: broken } = await createArticle({ topicSlug, published: false, body: bodyWithImage(`/api/article-images/${missing}`) });
    await createArticle({ topicSlug, body: bodyWithImage(`/api/article-images/${present}`) });

    expect(await exportContentTransfer("topic", topicSlug)).toEqual({
      error: `Article “${broken}” references an uploaded image that could not be found. Remove the image or upload it again, then export again.`,
    });

    const { slug: second } = await createArticle({ topicSlug, body: bodyWithImage(`/api/article-images/${missing}`) });
    const result = await exportContentTransfer("topic", topicSlug);
    expect(result).toEqual({ error: expect.stringMatching(/^Articles “.+”, “.+” reference an uploaded image that could not be found\./) });
    expect("error" in result && result.error).toContain(`“${broken}”`);
    expect("error" in result && result.error).toContain(`“${second}”`);
  });
});
