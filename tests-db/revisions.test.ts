import { describe, expect, it } from "vitest";
import {
  readLockedArticle,
  readWorkingDraft,
  recordBaseline,
  recordRevision,
  saveWorkingDraft,
} from "@/lib/admin/article-editorial";
import { queryRows, withTransaction } from "@/lib/postgres";
import { createArticle, createEditor, createTopic, paragraph, revisions, snapshot } from "./fixtures";

type Kind = Parameters<typeof recordRevision>[3];

async function setup() {
  const [editor, otherEditor] = [await createEditor("Editor A"), await createEditor("Editor B")];
  const { slug, topicSlug } = await createArticle({ published: false });
  // Each call is its own transaction, like each save in the editor.
  const save = (text: string, kind: Kind = "draft", editorId = editor, merge = true) => withTransaction(
    (client) => recordRevision(client, slug, snapshot(slug, topicSlug, text), kind, editorId, { merge }),
  );
  return { editor, otherEditor, slug, topicSlug, save };
}

/** Moves a revision back in time instead of waiting. */
async function age(id: string, { created, mergedSince }: { created?: string; mergedSince?: string }) {
  await queryRows(
    `UPDATE article_revisions
     SET created_at = COALESCE(statement_timestamp() - $2::interval, created_at),
         merged_since = COALESCE(statement_timestamp() - $3::interval, merged_since)
     WHERE id = $1`,
    [id, created ?? null, mergedSince ?? null],
  );
}

describe("recordRevision draft merging", () => {
  it("updates the same revision when the same editor saves again within 10 minutes", async () => {
    const { slug, save } = await setup();
    await save("first");
    const [first] = await revisions(slug);
    expect(first).toMatchObject({ kind: "draft", bodyText: "first", mergeable: true });
    expect(first.mergedSince).toEqual(first.createdAt);

    await age(first.id, { created: "9 minutes", mergedSince: "50 minutes" });
    const [aged] = await revisions(slug);
    await save("second");

    const rows = await revisions(slug);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: first.id, kind: "draft", bodyText: "second", title: "Title second", mergeable: true });
    // The merged revision moves to the latest save; its first-save time stays.
    expect(rows[0].createdAt.getTime()).toBeGreaterThan(aged.createdAt.getTime());
    expect(rows[0].mergedSince).toEqual(aged.mergedSince);
  });

  it("inserts a new revision for a different editor", async () => {
    const { slug, save, otherEditor } = await setup();
    await save("first");
    await save("second", "draft", otherEditor);
    await save("third");

    const rows = await revisions(slug);
    expect(rows.map(({ bodyText }) => bodyText)).toEqual(["first", "second", "third"]);
  });

  it("inserts a new revision more than 10 minutes after the last save", async () => {
    const { slug, save } = await setup();
    await save("first");
    const [first] = await revisions(slug);
    await age(first.id, { created: "11 minutes", mergedSince: "11 minutes" });
    await save("second");

    const rows = await revisions(slug);
    expect(rows.map(({ bodyText }) => bodyText)).toEqual(["first", "second"]);
    expect(rows[1].mergeable).toBe(true);
  });

  it("stops merging an hour after the revision's first save", async () => {
    const { slug, save } = await setup();
    await save("first");
    const [first] = await revisions(slug);
    await age(first.id, { created: "1 minute", mergedSince: "61 minutes" });
    await save("second");

    const rows = await revisions(slug);
    expect(rows.map(({ bodyText }) => bodyText)).toEqual(["first", "second"]);
    // The new revision starts its own hour.
    expect(rows[1].mergedSince).toEqual(rows[1].createdAt);
  });

  it("does not merge without the merge option", async () => {
    const { slug, save, editor } = await setup();
    // Unpublishing records a draft revision without merging.
    await save("unpublished", "draft", editor, false);
    await save("first");
    await save("second", "draft", editor, false);
    await save("third");

    const rows = await revisions(slug);
    expect(rows.map(({ bodyText, mergeable }) => [bodyText, mergeable])).toEqual([
      ["unpublished", false],
      ["first", true],
      ["second", false],
      ["third", true],
    ]);
  });

  it.each(["published", "restored"] as const)("always inserts %s revisions and never merges into them", async (kind) => {
    const { slug, save } = await setup();
    await save("draft");
    await save(kind, kind);
    await save("after");

    const rows = await revisions(slug);
    expect(rows.map(({ kind: rowKind, bodyText, mergeable }) => [rowKind, bodyText, mergeable])).toEqual([
      ["draft", "draft", true],
      [kind, kind, false],
      ["draft", "after", true],
    ]);
    expect(rows[1].published).toBe(kind === "published");
  });

  it.each(["published", "restored", "baseline"])("never merges into a %s revision, even one marked mergeable", async (kind) => {
    const { slug, topicSlug, save, editor } = await setup();
    // Neither the app nor the schema marks these mergeable, but an SQL import could.
    await queryRows(
      `INSERT INTO article_revisions
         (article_slug, slug, title, summary, topic_slug, topic_slugs, body, body_text, published, kind, editor_id,
          mergeable, merged_since)
       VALUES ($1, $1, 'Imported', '', $2, ARRAY[$2], $5::jsonb, 'imported', $3 = 'published', $3, $4,
               true, statement_timestamp())`,
      [slug, topicSlug, kind, editor, JSON.stringify(paragraph("imported"))],
    );
    await save("after");

    const rows = await revisions(slug);
    expect(rows.map(({ kind: rowKind, bodyText }) => [rowKind, bodyText])).toEqual([[kind, "imported"], ["draft", "after"]]);
  });

  it("never merges into a baseline revision", async () => {
    const { slug, save, editor } = await setup();
    await withTransaction(async (client) => {
      const [{ token }] = (await client.query<{ token: string }>(
        `SELECT to_char(updated AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS token FROM articles WHERE slug = $1`,
        [slug],
      )).rows;
      const article = await readLockedArticle(client, slug, token);
      if (!article || article === "trashed") throw new Error("The article should be locked.");
      await recordBaseline(client, { ...article, lastEditorId: editor });
      // A second baseline is never added once history exists.
      await recordBaseline(client, { ...article, lastEditorId: editor });
    });
    // Make the baseline look like a mergeable draft by this editor in every other respect.
    await queryRows("UPDATE article_revisions SET created_at = statement_timestamp() WHERE article_slug = $1", [slug]);
    await save("after");

    const rows = await revisions(slug);
    expect(rows.map(({ kind, mergeable }) => [kind, mergeable])).toEqual([["baseline", false], ["draft", true]]);
  });

  it("only merges into the latest revision", async () => {
    const { slug, save, otherEditor } = await setup();
    await save("first");
    await save("other", "draft", otherEditor);
    await save("second");
    await save("third");

    const rows = await revisions(slug);
    expect(rows.map(({ bodyText }) => bodyText)).toEqual(["first", "other", "third"]);
  });
});

describe("saveWorkingDraft", () => {
  it("gives every save a newer version token, even within one transaction", async () => {
    const { slug, topicSlug, editor } = await setup();
    const tokens = await withTransaction(async (client) => {
      const seen: string[] = [];
      for (const text of ["one", "two", "three"]) {
        await saveWorkingDraft(client, slug, snapshot(slug, topicSlug, text), editor);
        const draft = await readWorkingDraft(client, slug);
        expect(draft?.bodyText).toBe(text);
        seen.push(draft!.updatedToken);
      }
      return seen;
    });
    expect(new Set(tokens).size).toBe(3);
    expect([...tokens].sort()).toEqual(tokens);
  });
});

describe("readLockedArticle", () => {
  it("returns the primary topic first, then additional topics, and refuses a stale version token", async () => {
    const { slug, topicSlug } = await createArticle();
    const extra = await createTopic();
    await queryRows("INSERT INTO article_topics (article_slug, topic_slug) VALUES ($1, $2), ($1, $3)", [slug, topicSlug, extra]);
    const [{ token }] = await queryRows<{ token: string }>(
      `SELECT to_char(updated AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS token FROM articles WHERE slug = $1`,
      [slug],
    );

    const [current, stale] = await withTransaction(async (client) => [
      await readLockedArticle(client, slug, token),
      await readLockedArticle(client, slug, "2000-01-01T00:00:00.000000Z"),
    ]);
    expect(current).toMatchObject({ slug, topicSlug, topicSlugs: [topicSlug, extra], published: true, reviewToken: "0" });
    expect(stale).toBeNull();
  });
});
