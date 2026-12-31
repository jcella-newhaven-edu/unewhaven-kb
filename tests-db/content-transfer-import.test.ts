import { describe, expect, it } from "vitest";
import { articleTemplate } from "@/lib/admin/article-templates";
import { exportContentTransfer } from "@/lib/admin/content-transfer-export";
import { parseContentTransfer, type ValidatedTransfer } from "@/lib/admin/content-transfer-format";
import { planContentTransfer } from "@/lib/admin/content-transfer-import";
import { transferIssueLimit, type TransferMode } from "@/lib/admin/content-transfer-types";
import { queryRows } from "@/lib/postgres";
import { createArticle, createEditor, createTopic, revisions, uniqueSlug } from "./fixtures";

function transfer(
  articles: Record<string, unknown>[],
  topics: Record<string, unknown>[] = [],
  redirects?: Record<string, unknown>[],
): ValidatedTransfer {
  const parsed = parseContentTransfer(JSON.stringify({ format: "unewhaven-kb", version: 1, topics, articles, redirects }));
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

  it("ends review requests about content it replaced, published or not, records it, and leaves a working draft's alone", async () => {
    const actor = await createEditor("Importer", "admin");
    const [student] = await queryRows<{ id: string }>(
      `INSERT INTO admin_accounts (tenant_id, object_id, display_name, role)
       VALUES (gen_random_uuid(), gen_random_uuid(), 'Sam Student', 'student_worker') RETURNING id::text`,
    );
    const published = await createArticle({ published: false });
    const replaced = await createArticle({ published: false });
    const live = await createArticle({ published: true });
    await queryRows(
      `INSERT INTO article_working_drafts (article_slug, slug, title, summary, topic_slug, topic_slugs, body, body_text, updated)
       SELECT slug, slug, 'Draft title', summary, topic_slug, ARRAY[topic_slug], body, body_text, statement_timestamp()
       FROM articles WHERE slug = $1`,
      [live.slug],
    );
    await queryRows(
      "INSERT INTO article_review_requests (article_slug, submitted_by) VALUES ($1, $4), ($2, $4), ($3, $4)",
      [published.slug, replaced.slug, live.slug, student.id],
    );

    const result = await importContent(transfer([
      { slug: published.slug, title: "Imported", topicSlug: published.topicSlug, bodyText: "Imported body", published: true },
      // Still unpublished, but no longer what the student worker submitted.
      { slug: replaced.slug, title: "Imported draft", topicSlug: replaced.topicSlug, bodyText: "Imported body", published: false },
      { slug: live.slug, title: "Imported live", topicSlug: live.topicSlug, bodyText: "Imported body", published: true },
    ]), actor);
    expect(result).toMatchObject({ summary: { articles: { updated: 3 } } });

    const slugs = [published.slug, replaced.slug, live.slug];
    const requests = await queryRows<{ slug: string }>(
      'SELECT article_slug AS slug FROM article_review_requests WHERE article_slug = ANY($1::text[])', [slugs],
    );
    expect(requests).toEqual([{ slug: live.slug }]);
    const ended = await queryRows<{ slug: string; label: string; actorId: string; details: Record<string, unknown> }>(
      `SELECT entity_id AS slug, entity_label AS label, actor_id::text AS "actorId", details FROM audit_events
       WHERE action = 'article.review_withdrawn' AND entity_id = ANY($1::text[])`,
      [slugs],
    );
    const bySlug = (a: { slug: string }, b: { slug: string }) => (a.slug < b.slug ? -1 : 1);
    expect(ended.sort(bySlug)).toEqual([
      { slug: published.slug, label: "Imported", actorId: actor, details: { byImport: true, submittedBy: "Sam Student", returned: false } },
      { slug: replaced.slug, label: "Imported draft", actorId: actor, details: { byImport: true, submittedBy: "Sam Student", returned: false } },
    ].sort(bySlug));
  });

  it("imports published articles with template text, and says which they are", async () => {
    const actor = await createEditor("Importer", "admin");
    const topicSlug = await createTopic();
    const [templated, draft, written] = ["templated", "draft", "written"].map(uniqueSlug);
    const body = articleTemplate("how-to").body;
    const data = transfer([
      { slug: templated, title: "Templated", topicSlug, body, published: true },
      // Drafts can keep template text until they're published.
      { slug: draft, title: "Draft", topicSlug, body, published: false },
      { slug: written, title: "Written", topicSlug, bodyText: "Open GlobalProtect.", published: true },
    ]);

    const preview = await planContentTransfer(data, "update", actor, "0".repeat(64));
    expect(preview).toMatchObject({ summary: { publishedArticles: 2, templateText: { articles: 1, slugs: [templated] } } });
    expect(await importContent(data, actor)).toMatchObject({ summary: { templateText: { articles: 1, slugs: [templated] } } });
    const [article] = await queryRows<{ published: boolean }>("SELECT published FROM articles WHERE slug = $1", [templated]);
    expect(article).toEqual({ published: true });
    const [event] = await queryRows<{ details: Record<string, unknown> }>(
      "SELECT details FROM audit_events WHERE actor_id = $1 AND action = 'content.imported'", [actor],
    );
    expect(event.details).toMatchObject({ templateTextArticles: 1 });
    expect(event.details).not.toHaveProperty("templateText");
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

  it("lists at most transferIssueLimit problems, as the file check does", async () => {
    const actor = await createEditor("Importer", "admin");
    const topicSlug = await createTopic();
    const trashed = await Promise.all(Array.from({ length: 15 }, () => createArticle({ topicSlug })));
    await queryRows("UPDATE articles SET published = false, deleted_at = now(), was_published = true WHERE slug = ANY($1::text[])", [trashed.map(({ slug }) => slug)]);
    const missingTopic = uniqueSlug("missing");
    const data = transfer([
      ...trashed.map(({ slug }) => ({ slug, title: "Trashed", topicSlug, bodyText: "Body" })),
      ...Array.from({ length: 15 }, () => ({ slug: uniqueSlug("new"), title: "New", topicSlug: missingTopic, bodyText: "Body" })),
    ]);
    const preview = await planContentTransfer(data, "update", actor, "0".repeat(64));
    if (!("issues" in preview) || !preview.issues) throw new Error(`Expected issues: ${JSON.stringify(preview)}`);
    expect(preview.issues).toHaveLength(transferIssueLimit);
    expect(preview.issues.slice(0, 15)).toEqual(trashed.map(() => expect.stringContaining("is in the trash here")));
    expect(preview.issues.slice(15)).toEqual(Array.from({ length: 5 }, () => expect.stringContaining(`missing topic “${missingTopic}”`)));

    // Old URLs from the file that are still articles here.
    const renamed = await Promise.all(Array.from({ length: 25 }, () => createArticle({ topicSlug })));
    const target = uniqueSlug("target");
    const redirects = transfer(
      [{ slug: target, title: "Target", topicSlug, bodyText: "Body" }],
      [],
      renamed.map(({ slug }) => ({ oldSlug: slug, articleSlug: target })),
    );
    const refused = await planContentTransfer(redirects, "update", actor, "0".repeat(64));
    if (!("issues" in refused) || !refused.issues) throw new Error(`Expected issues: ${JSON.stringify(refused)}`);
    expect(refused.issues).toHaveLength(transferIssueLimit);
    expect(refused.issues.every((issue) => issue.includes("but an article here still uses"))).toBe(true);
  });

  it("skips articles and topics that already match in update mode, keeping their Updated date", async () => {
    const actor = await createEditor("Importer", "admin");
    const topic = uniqueSlug("topic");
    const extra = await createTopic();
    const slug = uniqueSlug("article");
    const data = (topicTitle: string, additionalTopicSlugs: string[] = []) => transfer(
      [{ slug, title: "Same", topicSlug: topic, additionalTopicSlugs, bodyText: "Same body", published: true }],
      [{ slug: topic, title: topicTitle }],
    );
    const updated = async () => (await queryRows<{ updated: Date }>(
      "SELECT updated FROM articles WHERE slug = $1", [slug],
    ))[0].updated.toISOString();
    const kinds = async () => (await revisions(slug)).map(({ kind }) => kind);

    await importContent(data("Imported topic"), actor);
    await queryRows("UPDATE articles SET updated = '2025-01-01T00:00:00Z' WHERE slug = $1", [slug]);

    expect(await importContent(data("Imported topic"), actor)).toMatchObject({ summary: {
      topics: { created: 0, updated: 0, skipped: 1 },
      articles: { created: 0, updated: 0, skipped: 1 },
      publishedArticles: 0,
    } });
    expect(await updated()).toBe("2025-01-01T00:00:00.000Z");
    expect(await kinds()).toEqual(["published"]);

    // A new topic title is a topic update only.
    expect(await importContent(data("Renamed topic"), actor)).toMatchObject({ summary: {
      topics: { updated: 1, skipped: 0 },
      articles: { updated: 0, skipped: 1 },
    } });
    expect(await updated()).toBe("2025-01-01T00:00:00.000Z");

    // A change to the article's topics alone is still an article update.
    expect(await importContent(data("Renamed topic", [extra]), actor))
      .toMatchObject({ summary: { articles: { updated: 1, skipped: 0 }, publishedArticles: 1 } });
    expect(await updated()).not.toBe("2025-01-01T00:00:00.000Z");
    expect(await kinds()).toEqual(["published", "published"]);
  });

  it("skips an unchanged article whose topic is only on the article row, as an SQL import leaves it", async () => {
    const actor = await createEditor("Importer", "admin");
    const { slug, topicSlug } = await createArticle();
    await queryRows("UPDATE articles SET updated = '2025-01-01T00:00:00Z' WHERE slug = $1", [slug]);
    const exported = await exportContentTransfer("topic", topicSlug, actor);
    if (!("json" in exported)) throw new Error(exported.error);
    const parsed = parseContentTransfer(exported.json);
    if ("issues" in parsed) throw new Error(parsed.issues.join("\n"));

    expect(await importContent(parsed.data, actor)).toMatchObject({ summary: {
      articles: { created: 0, updated: 0, skipped: 1 },
    } });
    const [{ updated }] = await queryRows<{ updated: Date }>("SELECT updated FROM articles WHERE slug = $1", [slug]);
    expect(updated.toISOString()).toBe("2025-01-01T00:00:00.000Z");
    expect(await revisions(slug)).toEqual([]);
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

  describe("redirects", () => {
    function redirectsTo(articleSlug: string) {
      return queryRows<{ oldSlug: string }>(
        'SELECT old_slug AS "oldSlug" FROM article_slug_redirects WHERE article_slug = $1 ORDER BY old_slug', [articleSlug],
      ).then((rows) => rows.map(({ oldSlug }) => oldSlug));
    }

    it("adds the file's redirects to new and existing articles", async () => {
      const actor = await createEditor("Importer", "admin");
      const { slug: existing, topicSlug } = await createArticle({ bodyText: "Kept" });
      const created = uniqueSlug("created");
      const [oldExisting, oldCreated] = [uniqueSlug("old"), uniqueSlug("old")];

      const result = await importContent(transfer(
        [
          { slug: existing, title: "Existing", topicSlug, bodyText: "Ignored" },
          { slug: created, title: "Created", topicSlug, bodyText: "New", published: true },
        ],
        [],
        [{ oldSlug: oldExisting, articleSlug: existing }, { oldSlug: oldCreated, articleSlug: created }],
      ), actor, "skip");

      expect(result).toMatchObject({
        summary: { articles: { created: 1, skipped: 1 }, redirects: { created: 2, updated: 0, skipped: 0 } },
      });
      expect(await redirectsTo(existing)).toEqual([oldExisting]);
      expect(await redirectsTo(created)).toEqual([oldCreated]);
    });

    it("exports the old URLs of exported articles, so an import elsewhere recreates them", async () => {
      const actor = await createEditor("Importer", "admin");
      const { slug: original, topicSlug } = await createArticle({ bodyText: "Renamed body" });
      const renamed = uniqueSlug("renamed");
      // Renaming records the old slug as a redirect.
      await queryRows("UPDATE articles SET slug = $2 WHERE slug = $1", [original, renamed]);
      // A legacy redirect that import couldn't route is left out instead of failing the file.
      const unroutable = `${uniqueSlug("old")}%20`;
      await queryRows("INSERT INTO article_slug_redirects (old_slug, article_slug) VALUES ($1, $2)", [unroutable, renamed]);
      const { slug: elsewhere } = await createArticle();
      const elsewhereOld = uniqueSlug("old");
      await queryRows("INSERT INTO article_slug_redirects (old_slug, article_slug) VALUES ($1, $2)", [elsewhereOld, elsewhere]);

      const exported = await exportContentTransfer("topic", topicSlug, actor);
      if (!("json" in exported)) throw new Error(exported.error);
      const file = JSON.parse(exported.json);
      expect(file.redirects).toEqual([{ oldSlug: original, articleSlug: renamed }]);

      // The same file on a stack where the article is gone imports it with its old URL.
      await queryRows("DELETE FROM articles WHERE slug = $1", [renamed]);
      const parsed = parseContentTransfer(exported.json);
      if ("issues" in parsed) throw new Error(parsed.issues.join("\n"));
      expect(await importContent(parsed.data, actor)).toMatchObject({
        summary: { articles: { created: 1 }, redirects: { created: 1, updated: 0, skipped: 0 } },
      });
      expect(await redirectsTo(renamed)).toEqual([original]);
    });

    it("imports files without redirects as before", async () => {
      const actor = await createEditor("Importer", "admin");
      const { slug, topicSlug } = await createArticle();
      const result = await importContent(transfer([{ slug, title: "Updated", topicSlug, bodyText: "Body" }]), actor);
      expect(result).toMatchObject({ summary: { redirects: { created: 0, updated: 0, skipped: 0 } } });
      expect(await redirectsTo(slug)).toEqual([]);
    });

    it("reports an article that the file says was renamed, instead of keeping a duplicate", async () => {
      const actor = await createEditor("Importer", "admin");
      // The source renamed vpn-setup to vpn-setup-windows; here it still has the old slug.
      const { slug: oldSlug, topicSlug } = await createArticle({ bodyText: "Old copy", published: true });
      const renamed = uniqueSlug("renamed");
      const data = transfer(
        [{ slug: renamed, title: "Renamed", topicSlug, bodyText: "New copy", published: true }],
        [],
        [{ oldSlug, articleSlug: renamed }],
      );

      const preview = await planContentTransfer(data, "update", actor, "0".repeat(64));
      expect(preview).toEqual({
        error: "The file has references that cannot be imported.",
        issues: [
          `The file redirects “${oldSlug}” to “${renamed}”, but an article here still uses “${oldSlug}”. `
          + `Rename that article to “${renamed}”, or delete it and then delete it permanently from the trash, then import again.`,
        ],
      });

      // Renaming it here, as the issue suggests, makes the same file import as an update.
      await queryRows("UPDATE articles SET slug = $2 WHERE slug = $1", [oldSlug, renamed]);
      const result = await importContent(data, actor);
      expect(result).toMatchObject({
        summary: { articles: { created: 0, updated: 1 }, redirects: { created: 0, updated: 0, skipped: 1 } },
      });
      expect(await redirectsTo(renamed)).toEqual([oldSlug]);
      const articles = await queryRows<{ bodyText: string }>(
        'SELECT body_text AS "bodyText" FROM articles WHERE slug = ANY($1::text[])', [[oldSlug, renamed]],
      );
      expect(articles).toEqual([{ bodyText: "New copy" }]);
    });

    it("moves an existing redirect only in update mode", async () => {
      const actor = await createEditor("Importer", "admin");
      const { slug: first, topicSlug } = await createArticle();
      const { slug: second } = await createArticle({ topicSlug });
      const oldSlug = uniqueSlug("old");
      await queryRows("INSERT INTO article_slug_redirects (old_slug, article_slug) VALUES ($1, $2)", [oldSlug, first]);
      const data = transfer(
        [{ slug: second, title: "Second", topicSlug, bodyText: "Second" }], [], [{ oldSlug, articleSlug: second }],
      );

      expect(await importContent(data, actor, "skip"))
        .toMatchObject({ summary: { redirects: { created: 0, updated: 0, skipped: 1 } } });
      expect(await redirectsTo(first)).toEqual([oldSlug]);

      expect(await importContent(data, actor, "update"))
        .toMatchObject({ summary: { redirects: { created: 0, updated: 1, skipped: 0 } } });
      expect(await redirectsTo(first)).toEqual([]);
      expect(await redirectsTo(second)).toEqual([oldSlug]);
    });

    it("refuses to apply when an old slug became an article after the preview", async () => {
      const actor = await createEditor("Importer", "admin");
      const { slug, topicSlug } = await createArticle();
      const oldSlug = uniqueSlug("old");
      const data = transfer([{ slug, title: "Imported", topicSlug, bodyText: "Body" }], [], [{ oldSlug, articleSlug: slug }]);
      const digest = "0".repeat(64);

      const preview = await planContentTransfer(data, "update", actor, digest);
      if (!("token" in preview) || !preview.token) throw new Error("Preview failed");
      await createArticle({ slug: oldSlug, topicSlug });

      const result = await planContentTransfer(data, "update", actor, digest, preview.token);
      expect(result).toMatchObject({ error: expect.stringContaining("changed") });
      expect(await redirectsTo(slug)).toEqual([]);
    });
  });
});
