import { describe, expect, it } from "vitest";
import { parseContentTransfer, type ValidatedTransfer } from "@/lib/admin/content-transfer-format";
import { planContentTransfer } from "@/lib/admin/content-transfer-import";
import type { TransferMode } from "@/lib/admin/content-transfer-types";
import { queryRows } from "@/lib/postgres";
import { createArticle, createEditor, createTopic, revisions, uniqueSlug } from "./fixtures";

function transfer(articles: Record<string, unknown>[], topics: Record<string, unknown>[] = []): ValidatedTransfer {
  const parsed = parseContentTransfer(JSON.stringify({ format: "unewhaven-kb", version: 1, topics, articles }));
  if ("issues" in parsed) throw new Error(parsed.issues.join("\n"));
  return parsed.data;
}

/** Preview, then apply with the preview's token, as the admin import page does. */
async function importContent(data: ValidatedTransfer, actorId: string, mode: TransferMode = "update") {
  const digest = "0".repeat(64);
  const preview = await planContentTransfer(data, mode, actorId, digest);
  if (!("token" in preview) || !preview.token) throw new Error(`Preview failed: ${JSON.stringify(preview)}`);
  return planContentTransfer(data, mode, actorId, digest, preview.token);
}

describe("content import", () => {
  it("records the pre-import content as a baseline before overwriting an article with no history", async () => {
    const actor = await createEditor("Importer", "admin");
    const { slug, topicSlug } = await createArticle({ title: "Before import", bodyText: "Old body", published: true });
    expect(await revisions(slug)).toEqual([]);

    const result = await importContent(transfer([
      { slug, title: "After import", topicSlug, bodyText: "New body", published: false },
    ]), actor);
    expect(result).toMatchObject({ summary: { articles: { created: 0, updated: 1, skipped: 0 } } });

    const rows = await revisions(slug);
    expect(rows.map(({ kind, title, bodyText, published, editorId }) => ({ kind, title, bodyText, published, editorId })))
      .toEqual([
        { kind: "baseline", title: "Before import", bodyText: "Old body", published: true, editorId: null },
        { kind: "draft", title: "After import", bodyText: "New body", published: false, editorId: actor },
      ]);
    const [article] = await queryRows<{ title: string; published: boolean }>(
      "SELECT title, published FROM articles WHERE slug = $1", [slug],
    );
    expect(article).toEqual({ title: "After import", published: false });
  });

  it("adds no second baseline for an article that already has history", async () => {
    const actor = await createEditor("Importer", "admin");
    const { slug, topicSlug } = await createArticle({ bodyText: "Version 1" });
    const data = (text: string) => transfer([{ slug, title: "Imported", topicSlug, bodyText: text, published: true }]);

    await importContent(data("Version 2"), actor);
    await importContent(data("Version 3"), actor);

    const rows = await revisions(slug);
    expect(rows.map(({ kind, bodyText }) => [kind, bodyText])).toEqual([
      ["baseline", "Version 1"],
      ["published", "Version 2"],
      ["published", "Version 3"],
    ]);
  });

  it("creates new articles with topics and a single revision", async () => {
    const actor = await createEditor("Importer", "admin");
    const topic = uniqueSlug("topic");
    const extra = await createTopic();
    const slug = uniqueSlug("article");

    const result = await importContent(transfer(
      [{ slug, title: "New", topicSlug: topic, additionalTopicSlugs: [extra], bodyText: "Hello", published: true }],
      [{ slug: topic, title: "Imported topic" }],
    ), actor);
    expect(result).toMatchObject({ summary: { topics: { created: 1 }, articles: { created: 1 }, publishedArticles: 1 } });

    expect((await revisions(slug)).map(({ kind }) => kind)).toEqual(["published"]);
    const memberships = await queryRows<{ topicSlug: string }>(
      'SELECT topic_slug AS "topicSlug" FROM article_topics WHERE article_slug = $1 ORDER BY topic_slug', [slug],
    );
    expect(memberships.map(({ topicSlug }) => topicSlug).sort()).toEqual([extra, topic].sort());
  });

  it("refuses to apply when the article changed after the preview", async () => {
    const actor = await createEditor("Importer", "admin");
    const { slug, topicSlug } = await createArticle({ bodyText: "Original" });
    const data = transfer([{ slug, title: "Imported", topicSlug, bodyText: "Imported", published: true }]);
    const digest = "0".repeat(64);

    const preview = await planContentTransfer(data, "update", actor, digest);
    if (!("token" in preview) || !preview.token) throw new Error("Preview failed");
    await queryRows("UPDATE articles SET body_text = 'Edited meanwhile' WHERE slug = $1", [slug]);

    const result = await planContentTransfer(data, "update", actor, digest, preview.token);
    expect(result).toMatchObject({ error: expect.stringContaining("changed") });
    const [article] = await queryRows<{ bodyText: string }>('SELECT body_text AS "bodyText" FROM articles WHERE slug = $1', [slug]);
    expect(article.bodyText).toBe("Edited meanwhile");
    expect(await revisions(slug)).toEqual([]);
  });

  it("reports an article slug that is a live redirect instead of importing it", async () => {
    const actor = await createEditor("Importer", "admin");
    const { slug, topicSlug } = await createArticle({ published: true });
    const renamed = uniqueSlug("renamed");
    await queryRows("UPDATE articles SET slug = $2 WHERE slug = $1", [slug, renamed]);

    const preview = await planContentTransfer(
      transfer([{ slug, title: "Clash", topicSlug, bodyText: "Body" }]), "update", actor, "0".repeat(64),
    );
    expect(preview).toMatchObject({ issues: [expect.stringContaining(`reserved by a redirect to “${renamed}”`)] });
  });

  it("skips existing articles in skip mode", async () => {
    const actor = await createEditor("Importer", "admin");
    const { slug, topicSlug } = await createArticle({ bodyText: "Keep me" });
    const result = await importContent(transfer([{ slug, title: "Ignored", topicSlug, bodyText: "Ignored" }]), actor, "skip");
    expect(result).toMatchObject({ summary: { articles: { created: 0, updated: 0, skipped: 1 } } });
    expect(await revisions(slug)).toEqual([]);
    const [article] = await queryRows<{ bodyText: string }>('SELECT body_text AS "bodyText" FROM articles WHERE slug = $1', [slug]);
    expect(article.bodyText).toBe("Keep me");
  });
});
