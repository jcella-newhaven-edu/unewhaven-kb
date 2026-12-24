// The article trash, run against PostgreSQL: the real actions and data functions with the session and
// Next.js calls stubbed.
import type { JSONContent } from "@tiptap/core";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createArticle,
  discardWorkingDraft,
  restoreArticleRevision,
  trashArticle,
  unpublishArticle,
  updateArticle,
} from "@/lib/admin/actions";
import { getAdminArticle, listAdminArticles, listArticleRevisions } from "@/lib/admin/articles";
import { getAdminSession, readAdminSession, type AdminSession } from "@/lib/admin/auth";
import { exportContentTransfer } from "@/lib/admin/content-transfer-export";
import { parseContentTransfer, type ValidatedTransfer } from "@/lib/admin/content-transfer-format";
import { planContentTransfer } from "@/lib/admin/content-transfer-import";
import { removeOrphanedImages } from "@/lib/admin/image-cleanup";
import { markArticleReviewed } from "@/lib/admin/review-actions";
import { readArticleRevisionText } from "@/lib/admin/revision-actions";
import { deleteTopic } from "@/lib/admin/topic-actions";
import { listManagedTopics } from "@/lib/admin/topics";
import { listTrashedArticles, purgeExpiredTrash } from "@/lib/admin/trash";
import { purgeArticle, restoreArticle } from "@/lib/admin/trash-actions";
import { getManagedUser, listManagedUsers } from "@/lib/admin/users";
import { articleImageIds } from "@/lib/article-media-server";
import { listArticleFeedback, recordArticleFeedback } from "@/lib/data/article-feedback";
import {
  getAllArticles,
  getArticle,
  getArticlesByTopics,
  getRecentArticles,
  resolvePublishedArticleSlugs,
} from "@/lib/data/articles";
import { searchArticles } from "@/lib/data/search";
import { getTopics } from "@/lib/data/topics";
import { queryRows } from "@/lib/postgres";
import { articleInTrash, slugInTrash, TRASH_RETENTION_DAYS } from "@/lib/trash";
import { proxy } from "@/proxy";
import { GET as getImage } from "@/app/api/article-images/[id]/route";
import { closeLookupPool } from "./busy-pool";
import { createArticle as insertArticle, createEditor, createTopic, paragraph, uniqueSlug } from "./fixtures";

vi.mock("@/lib/admin/auth", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/admin/auth")>(),
  getAdminSession: vi.fn(),
  readAdminSession: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("next/navigation", () => ({
  RedirectType: { push: "push", replace: "replace" },
  redirect: vi.fn((location: string) => {
    throw new Error(`redirect ${location}`);
  }),
  unstable_rethrow: vi.fn(),
}));

afterAll(closeLookupPool);

type Session = AdminSession & { role: "admin" | "editor" };

async function signInAs(role: "admin" | "editor" = "admin", name = role === "admin" ? "Trash Admin" : "Student Editor") {
  const id = await createEditor(name, role);
  const session: Session = { id, displayName: name, email: null, role };
  vi.mocked(readAdminSession).mockResolvedValue(session);
  vi.mocked(getAdminSession).mockResolvedValue(session);
  return session;
}

/** Runs an action that ends with a redirect on success, returning where it went or the failure state. */
async function run(result: Promise<unknown>) {
  try {
    return await result;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("redirect ")) return { redirectedTo: error.message.slice(9) };
    throw error;
  }
}

function formOf(fields: Record<string, string | string[]>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    for (const entry of Array.isArray(value) ? value : [value]) form.append(name, entry);
  }
  return form;
}

const token = (column: string) => `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

type ArticleRow = {
  published: boolean;
  wasPublished: boolean | null;
  deletedBy: string | null;
  trashed: boolean;
  updatedToken: string;
  reviewToken: string;
  deletedToken: string | null;
  draftToken: string | null;
  title: string;
};

async function articleRow(slug: string): Promise<ArticleRow | undefined> {
  const [row] = await queryRows<ArticleRow>(
    `SELECT a.published, a.was_published AS "wasPublished", a.deleted_by::text AS "deletedBy",
            a.deleted_at IS NOT NULL AS trashed, ${token("a.updated")} AS "updatedToken",
            a.review_version::text AS "reviewToken", ${token("a.deleted_at")} AS "deletedToken",
            ${token("d.updated")} AS "draftToken", a.title
     FROM articles a LEFT JOIN article_working_drafts d ON d.article_slug = a.slug WHERE a.slug = $1`,
    [slug],
  );
  return row;
}

async function moveToTrash(slug: string) {
  const row = (await articleRow(slug))!;
  return run(trashArticle({}, formOf({ slug, updatedToken: row.updatedToken, draftToken: row.draftToken ?? "" })));
}

async function trashForm(slug: string) {
  return formOf({ slug, deletedToken: (await articleRow(slug))!.deletedToken! });
}

function count(sql: string, values: unknown[]) {
  return queryRows<{ count: number }>(`SELECT (${sql})::integer AS count`, values).then(([row]) => row.count);
}

function auditRows(where: string, values: unknown[]) {
  return queryRows<{ action: string; actorId: string | null; actorName: string | null; entityId: string; entityLabel: string; details: Record<string, unknown> }>(
    `SELECT action, actor_id::text AS "actorId", actor_name AS "actorName", entity_id AS "entityId",
            entity_label AS "entityLabel", details
     FROM audit_events WHERE ${where} ORDER BY id`,
    values,
  );
}

async function storeImage(age = "0 hours") {
  const [image] = await queryRows<{ id: string }>(
    `INSERT INTO article_images (content_type, content, created_at)
     VALUES ('image/png', '\\x89504e47'::bytea, statement_timestamp() - $1::interval) RETURNING id::text`,
    [age],
  );
  return image.id;
}

/**
 * The test files share one database, and tests-db/image-cleanup.test.ts empties article_images, so
 * articles other files left behind can reference images that no longer exist, which makes an "all"
 * export refuse. Puts those images back so the export depends only on this file's articles.
 */
async function restoreMissingImages() {
  const rows = await queryRows<{ body: JSONContent }>("SELECT body FROM articles WHERE deleted_at IS NULL");
  const ids = [...new Set(rows.flatMap(({ body }) => articleImageIds(body)))];
  await queryRows(
    `INSERT INTO article_images (id, content_type, content)
     SELECT id, 'image/png', '\\x89504e47'::bytea FROM unnest($1::uuid[]) AS id
     ON CONFLICT (id) DO NOTHING`,
    [ids],
  );
}

function withImage(text: string, id: string): JSONContent {
  return {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text }] },
      { type: "image", attrs: { src: `/api/article-images/${id}`, alt: "Screenshot" } },
    ],
  };
}

/**
 * A published article with everything the trash must keep: two topics, a revision, a working draft,
 * a redirect from an old slug, feedback and an uploaded image.
 */
async function richArticle(title = "Reset your password") {
  const [primary, secondary] = [await createTopic(), await createTopic()];
  const image = await storeImage();
  const oldSlug = uniqueSlug("old");
  const { slug } = await insertArticle({ slug: oldSlug, topicSlug: primary, title, body: withImage(`Body of ${title}`, image) });
  const slugNow = uniqueSlug("reset");
  await queryRows("UPDATE articles SET slug = $2 WHERE slug = $1", [slug, slugNow]);
  await queryRows("INSERT INTO article_topics (article_slug, topic_slug) VALUES ($1, $2), ($1, $3)", [slugNow, primary, secondary]);
  await queryRows(
    `INSERT INTO article_revisions (article_slug, slug, title, summary, topic_slug, topic_slugs, body, body_text, published, kind)
     SELECT slug, slug, title, summary, topic_slug, ARRAY[topic_slug], body, body_text, true, 'published' FROM articles WHERE slug = $1`,
    [slugNow],
  );
  await queryRows(
    `INSERT INTO article_working_drafts (article_slug, slug, title, summary, topic_slug, topic_slugs, body, body_text, updated)
     SELECT slug, slug, 'Draft title', summary, topic_slug, ARRAY[topic_slug], body, body_text, statement_timestamp()
     FROM articles WHERE slug = $1`,
    [slugNow],
  );
  await queryRows("INSERT INTO article_feedback_daily (article_slug, day, helpful, distinct_clients) VALUES ($1, current_date, 2, 1)", [slugNow]);
  return { slug: slugNow, oldSlug, primary, secondary, image };
}

async function kept(slug: string) {
  return {
    revisions: await count("SELECT count(*) FROM article_revisions WHERE article_slug = $1", [slug]),
    drafts: await count("SELECT count(*) FROM article_working_drafts WHERE article_slug = $1", [slug]),
    redirects: await count("SELECT count(*) FROM article_slug_redirects WHERE article_slug = $1", [slug]),
    topics: await count("SELECT count(*) FROM article_topics WHERE article_slug = $1", [slug]),
    feedback: await count("SELECT count(*) FROM article_feedback_daily WHERE article_slug = $1", [slug]),
  };
}

beforeEach(() => {
  vi.mocked(readAdminSession).mockReset();
  vi.mocked(getAdminSession).mockReset();
});

describe("moving an article to the trash", () => {
  it("unpublishes it and keeps its history, working draft, redirects, topics, feedback and images", async () => {
    const admin = await signInAs("admin");
    const { slug, oldSlug, primary, secondary, image } = await richArticle();
    const before = await kept(slug);
    expect(before).toEqual({ revisions: 1, drafts: 1, redirects: 1, topics: 2, feedback: 1 });

    expect(await moveToTrash(slug)).toEqual({ redirectedTo: "/admin?trashed=1" });

    expect(await articleRow(slug)).toMatchObject({ published: false, wasPublished: true, deletedBy: admin.id, trashed: true });
    expect(await kept(slug)).toEqual(before);
    expect(await count("SELECT count(*) FROM article_images WHERE id = $1", [image])).toBe(1);

    const [event] = await auditRows("actor_id = $1", [admin.id]);
    expect(event).toMatchObject({
      action: "article.trashed",
      entityId: slug,
      entityLabel: "Reset your password",
      details: { wasPublished: true, topics: [primary, secondary], workingDraft: true },
    });
    expect(oldSlug).not.toBe(slug);
  });

  it("is for administrators only, and checks the article hasn't changed", async () => {
    await signInAs("editor");
    const { slug } = await insertArticle();
    expect(await moveToTrash(slug)).toEqual({ error: "Only administrators can move articles to the trash." });
    expect((await articleRow(slug))!.trashed).toBe(false);

    await signInAs("admin");
    const stale = formOf({ slug, updatedToken: "2000-01-01T00:00:00.000000Z", draftToken: "" });
    expect(await run(trashArticle({}, stale))).toEqual({ error: "This article changed or was removed. Reload the page before trying again." });
    expect(await moveToTrash(slug)).toEqual({ redirectedTo: "/admin?trashed=1" });
    expect(await moveToTrash(slug)).toEqual({ error: "This article is already in the trash." });
  });
});

describe("a trashed article", () => {
  it("is gone from every public query, the proxy, feedback and the public image route", async () => {
    await signInAs("admin");
    const { slug, oldSlug, primary, image } = await richArticle("Unique trashed zebra article");
    expect(await getArticle(slug)).not.toBeNull();
    await moveToTrash(slug);
    vi.mocked(getAdminSession).mockResolvedValue(null);

    expect(await getArticle(slug)).toBeNull();
    expect(await getArticle(oldSlug)).toBeNull();
    expect(await resolvePublishedArticleSlugs([slug, oldSlug])).toEqual([]);
    expect((await getArticlesByTopics([primary])).map((article) => article.slug)).not.toContain(slug);
    expect((await getAllArticles()).map((article) => article.slug)).not.toContain(slug);
    expect((await getRecentArticles(1000)).map((article) => article.slug)).not.toContain(slug);
    expect(await searchArticles("Unique trashed zebra")).toEqual([]);
    expect((await getTopics()).find((topic) => topic.slug === primary)?.articleCount ?? 0).toBe(0);

    for (const path of [`/articles/${slug}`, `/articles/${oldSlug}`]) {
      const response = await proxy(new NextRequest(new URL(path, "https://kb.example.edu")));
      expect(response.headers.get("x-middleware-rewrite"), path).toMatch(/\/_kb-not-found$/);
    }

    expect(await recordArticleFeedback({ slug, helpful: true, reason: null }, "192.0.2.10")).toBe("not-found");

    const response = await getImage(new Request(`https://kb.example.edu/api/article-images/${image}`), { params: Promise.resolve({ id: image }) });
    expect(response.status).toBe(404);
  });

  it("is left out of admin listings, counts, history, the feedback report and exports", async () => {
    const admin = await signInAs("admin");
    const { slug, primary } = await richArticle();
    await queryRows("UPDATE articles SET author_id = $2, last_editor_id = $2 WHERE slug = $1", [slug, admin.id]);
    await queryRows("UPDATE article_working_drafts SET last_editor_id = $2 WHERE article_slug = $1", [slug, admin.id]);
    const [revision] = await queryRows<{ id: string }>("SELECT id::text FROM article_revisions WHERE article_slug = $1", [slug]);
    await moveToTrash(slug);

    expect((await listAdminArticles()).map((article) => article.slug)).not.toContain(slug);
    expect(await getAdminArticle(slug)).toEqual({ trashed: true, slug, title: "Reset your password" });
    expect(await listArticleRevisions(slug)).toEqual({ revisions: [], hasOlder: false });
    expect(await readArticleRevisionText(slug, revision.id)).toEqual({ error: "This revision is no longer available. Reload the page." });

    const topic = (await listManagedTopics()).find(({ slug: topicSlug }) => topicSlug === primary)!;
    expect(topic).toMatchObject({ articleCount: 0, trashedCount: 1 });

    const user = (await listManagedUsers()).find(({ id }) => id === admin.id)!;
    expect(user).toMatchObject({ authoredCount: 0, latestEditCount: 0 });
    expect((await getManagedUser(admin.id))!.articles).toEqual([]);

    expect((await listArticleFeedback()).articles.map((article) => article.slug)).not.toContain(slug);

    await restoreMissingImages();
    const exported = await exportContentTransfer("all", undefined, admin.id);
    if ("error" in exported) throw new Error(exported.error);
    const data = JSON.parse(exported.json) as { articles: { slug: string }[]; redirects: { articleSlug: string }[] };
    expect(data.articles.map((article) => article.slug)).not.toContain(slug);
    expect(data.redirects.map((redirect) => redirect.articleSlug)).not.toContain(slug);
    const byTopic = await exportContentTransfer("topic", primary, admin.id);
    if ("error" in byTopic) throw new Error(byTopic.error);
    expect(JSON.parse(byTopic.json).articles).toEqual([]);
  });

  it("can't be saved, published, unpublished, restored to a revision, have its draft discarded or be marked reviewed", async () => {
    await signInAs("admin");
    const { slug, primary } = await richArticle();
    const [revision] = await queryRows<{ id: string }>("SELECT id::text FROM article_revisions WHERE article_slug = $1", [slug]);
    const row = (await articleRow(slug))!;
    await moveToTrash(slug);
    const version = { originalSlug: slug, updatedToken: row.updatedToken, draftToken: row.draftToken ?? "" };
    const edit = (fields: Record<string, string>) => formOf({
      ...version, slug, title: "Changed", summary: "", topicSlug: primary, body: JSON.stringify(paragraph("Changed")), ...fields,
    });

    await signInAs("editor");
    for (const [name, result] of [
      ["save", updateArticle({}, edit({ intent: "working-draft" }))],
      ["publish", updateArticle({}, edit({ intent: "apply", published: "true" }))],
      ["unpublish", unpublishArticle({}, formOf(version))],
      ["discard", discardWorkingDraft({}, formOf(version))],
      ["restore revision", restoreArticleRevision({}, formOf({ ...version, revisionId: revision.id }))],
      ["review", markArticleReviewed({}, formOf({ slug, updatedToken: row.updatedToken, reviewToken: row.reviewToken, reviewDueOn: "" }))],
    ] as const) {
      expect(await run(result), name).toEqual({ error: articleInTrash });
    }
    expect(await articleRow(slug)).toMatchObject({ title: "Reset your password", published: false, trashed: true });
  });

  it("keeps its slug and old URLs from new and renamed articles, naming the trash", async () => {
    await signInAs("admin");
    const { slug, oldSlug, primary } = await richArticle();
    await moveToTrash(slug);
    const { slug: other } = await insertArticle({ topicSlug: primary, published: false });

    for (const taken of [slug, oldSlug]) {
      const created = await run(createArticle({}, formOf({
        slug: taken, title: "New", summary: "", topicSlug: primary, published: "false", body: JSON.stringify(paragraph("New")),
      })));
      expect(created, taken).toEqual({ fieldErrors: { slug: slugInTrash } });

      const row = (await articleRow(other))!;
      const renamed = await run(updateArticle({}, formOf({
        originalSlug: other, updatedToken: row.updatedToken, draftToken: "", slug: taken, title: row.title, summary: "",
        topicSlug: primary, intent: "apply", published: "false",
      })));
      expect(renamed, taken).toMatchObject({ fieldErrors: { slug: slugInTrash } });
    }
  });

  it("refuses an import that would overwrite or revive it, or take its old URL, in either mode", async () => {
    const admin = await signInAs("admin");
    const { slug, oldSlug, primary } = await richArticle();
    await moveToTrash(slug);

    const file = (articles: Record<string, unknown>[], redirects: Record<string, unknown>[] = []): ValidatedTransfer => {
      const parsed = parseContentTransfer(JSON.stringify({ format: "unewhaven-kb", version: 1, topics: [], articles, redirects }));
      if ("issues" in parsed) throw new Error(parsed.issues.join("\n"));
      return parsed.data;
    };
    for (const mode of ["skip", "update"] as const) {
      const revived = await planContentTransfer(file([{ slug, title: "Imported", topicSlug: primary, bodyText: "Imported", published: true }]), mode, admin.id, "0".repeat(64));
      expect(revived, mode).toEqual({
        error: "The file has references that cannot be imported.",
        issues: [`Article “${slug}” is in the trash here. Restore it or delete it permanently, then import again.`],
      });
    }
    const aliased = await planContentTransfer(file([{ slug: oldSlug, title: "Imported", topicSlug: primary, bodyText: "Imported", published: true }]), "update", admin.id, "0".repeat(64));
    expect(aliased).toMatchObject({ issues: [expect.stringContaining("which is in the trash")] });

    const newcomer = uniqueSlug("newcomer");
    const moved = await planContentTransfer(file(
      [{ slug: newcomer, title: "Imported", topicSlug: primary, bodyText: "Imported", published: true }],
      [{ oldSlug, articleSlug: newcomer }],
    ), "update", admin.id, "0".repeat(64));
    expect(moved).toMatchObject({ issues: [expect.stringContaining(`redirects to “${slug}”, which is in the trash here`)] });

    expect(await articleRow(slug)).toMatchObject({ title: "Reset your password", trashed: true, published: false });
  });

  it("blocks deleting a topic it uses, naming how many trashed articles use it", async () => {
    await signInAs("admin");
    const { slug, primary, secondary } = await richArticle();
    const { slug: second } = await insertArticle({ topicSlug: primary, published: false });
    await moveToTrash(slug);
    await moveToTrash(second);
    const topicToken = async (topic: string) => (await listManagedTopics()).find(({ slug: s }) => s === topic)!.updatedToken;

    expect(await run(deleteTopic({}, formOf({ slug: primary, updatedToken: await topicToken(primary) })))).toEqual({
      error: "2 articles in the trash still use this topic. Restore them or delete them permanently first.",
    });
    expect(await run(deleteTopic({}, formOf({ slug: secondary, updatedToken: await topicToken(secondary) })))).toEqual({
      error: "1 article in the trash still uses this topic. Restore it or delete it permanently first.",
    });
  });

  it("keeps its images through image cleanup until it is deleted permanently", async () => {
    await signInAs("admin");
    const image = await storeImage("48 hours");
    const { slug } = await insertArticle({ body: withImage("Steps", image) });
    await moveToTrash(slug);
    await removeOrphanedImages();
    expect(await count("SELECT count(*) FROM article_images WHERE id = $1", [image])).toBe(1);

    expect(await run(purgeArticle({}, await trashForm(slug)))).toEqual({ redirectedTo: "/admin/trash?purged=1" });
    // Other tests' uploads may be in the same batch, so clean until this one is gone or nothing is left.
    while (await removeOrphanedImages());
    expect(await count("SELECT count(*) FROM article_images WHERE id = $1", [image])).toBe(0);
  });
});

describe("the Trash page", () => {
  it("lists trashed articles for administrators, newest first", async () => {
    const admin = await signInAs("admin", "Pat Admin");
    const { slug: first } = await insertArticle({ title: "First", published: true });
    const { slug: second } = await insertArticle({ title: "Second", published: false });
    await moveToTrash(first);
    await moveToTrash(second);

    const listed = (await listTrashedArticles()).filter(({ slug }) => slug === first || slug === second);
    expect(listed.map(({ slug, wasPublished, deletedByName }) => ({ slug, wasPublished, deletedByName }))).toEqual([
      { slug: second, wasPublished: false, deletedByName: "Pat Admin" },
      { slug: first, wasPublished: true, deletedByName: "Pat Admin" },
    ]);
    expect(listed[0].deletedAt).toBeInstanceOf(Date);
    expect(listed[0].deletedToken).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(admin.role).toBe("admin");
  });

  it("sends editors back to the dashboard", async () => {
    await signInAs("editor");
    await expect(listTrashedArticles()).rejects.toThrow("redirect /admin");
  });
});

describe("restoring an article", () => {
  it("brings it back unpublished with everything it had, and records who did it", async () => {
    const admin = await signInAs("admin");
    const { slug, oldSlug } = await richArticle();
    const before = await kept(slug);
    const oldToken = (await articleRow(slug))!.updatedToken;
    await moveToTrash(slug);

    expect(await run(restoreArticle({}, await trashForm(slug)))).toEqual({
      redirectedTo: `/admin/trash?${new URLSearchParams({ restored: slug })}`,
    });
    expect(await articleRow(slug)).toMatchObject({ published: false, wasPublished: null, deletedBy: null, trashed: false });
    expect(await kept(slug)).toEqual(before);
    // Forms opened before it went to the trash must reload.
    expect((await articleRow(slug))!.updatedToken).not.toBe(oldToken);
    // Its old URL still leads to it once it is published again.
    await queryRows("UPDATE articles SET published = true WHERE slug = $1", [slug]);
    expect(await getArticle(oldSlug)).toMatchObject({ slug });

    expect((await auditRows("actor_id = $1", [admin.id])).map(({ action, details }) => [action, details.wasPublished]))
      .toEqual([["article.trashed", true], ["article.restored", true]]);
  });

  it("is for administrators only, and refuses a stale page", async () => {
    await signInAs("admin");
    const { slug } = await insertArticle();
    await moveToTrash(slug);
    const form = await trashForm(slug);

    await signInAs("editor");
    expect(await run(restoreArticle({}, form))).toEqual({ error: "Only administrators can restore articles from the trash." });

    await signInAs("admin");
    expect(await run(restoreArticle({}, formOf({ slug, deletedToken: "2000-01-01T00:00:00.000000Z" })))).toEqual({
      error: "This article was restored, deleted or changed. Reload the page before trying again.",
    });
    await run(restoreArticle({}, form));
    expect(await run(restoreArticle({}, form))).toEqual({
      error: "This article was restored, deleted or changed. Reload the page before trying again.",
    });
  });

  it("refuses when the article's primary topic no longer exists", async () => {
    await signInAs("admin");
    const { slug, topicSlug } = await insertArticle({ published: false });
    await moveToTrash(slug);
    // Topic deletion refuses this, so remove it the way an SQL change could.
    await queryRows("DELETE FROM topics WHERE slug = $1", [topicSlug]);

    expect(await run(restoreArticle({}, await trashForm(slug)))).toEqual({
      error: `This article’s primary topic “${topicSlug}” no longer exists. Create a topic with that URL slug, then restore the article.`,
    });
    expect((await articleRow(slug))!.trashed).toBe(true);
  });
});

describe("deleting an article permanently", () => {
  it("removes it with what cascades from it and records a snapshot without the body", async () => {
    const admin = await signInAs("admin", "Pat Admin");
    const { slug, primary, secondary } = await richArticle("Secret body article");
    await moveToTrash(slug);

    expect(await run(purgeArticle({}, await trashForm(slug)))).toEqual({ redirectedTo: "/admin/trash?purged=1" });
    expect(await articleRow(slug)).toBeUndefined();
    expect(await kept(slug)).toEqual({ revisions: 0, drafts: 0, redirects: 0, topics: 0, feedback: 0 });

    const [, purged] = await auditRows("actor_id = $1", [admin.id]);
    expect(purged).toMatchObject({
      action: "article.purged",
      entityId: slug,
      entityLabel: "Secret body article",
      details: {
        slug,
        title: "Secret body article",
        topics: expect.arrayContaining([primary, secondary]),
        wasPublished: true,
        deletedAt: expect.stringMatching(/^\d{4}-/),
        deletedBy: "Pat Admin",
        automatic: false,
      },
    });
    expect(JSON.stringify(purged)).not.toContain("Body of");
  });

  it("is for administrators only, works only on trashed articles, and refuses a stale page", async () => {
    await signInAs("admin");
    const { slug } = await insertArticle();
    expect(await run(purgeArticle({}, formOf({ slug, deletedToken: "2000-01-01T00:00:00.000000Z" })))).toEqual({
      error: "This article was restored, deleted or changed. Reload the page before trying again.",
    });
    await moveToTrash(slug);
    const form = await trashForm(slug);

    await signInAs("editor");
    expect(await run(purgeArticle({}, form))).toEqual({ error: "Only administrators can delete articles permanently." });
    expect(await articleRow(slug)).toBeDefined();

    // Restored and trashed again: the first page's token no longer matches.
    await signInAs("admin");
    await run(restoreArticle({}, form));
    await moveToTrash(slug);
    expect(await run(purgeArticle({}, form))).toEqual({
      error: "This article was restored, deleted or changed. Reload the page before trying again.",
    });
    expect(await articleRow(slug)).toBeDefined();
  });
});

describe("the automatic purge", () => {
  async function trashDaysAgo(days: number) {
    const { slug } = await insertArticle({ published: false });
    await moveToTrash(slug);
    await queryRows("UPDATE articles SET deleted_at = statement_timestamp() - make_interval(days => $2) WHERE slug = $1", [slug, days]);
    return slug;
  }

  it(`deletes articles in the trash for more than ${TRASH_RETENTION_DAYS} days when Trash is opened, as the system`, async () => {
    await signInAs("admin");
    const recent = await trashDaysAgo(TRASH_RETENTION_DAYS - 1);
    const expired = await trashDaysAgo(TRASH_RETENTION_DAYS + 1);

    const listed = (await listTrashedArticles()).map(({ slug }) => slug);
    expect(listed).toContain(recent);
    expect(listed).not.toContain(expired);
    expect(await articleRow(expired)).toBeUndefined();

    expect(await auditRows("action = 'article.purged' AND entity_id = $1", [expired])).toEqual([expect.objectContaining({
      actorId: null,
      actorName: null,
      details: expect.objectContaining({ automatic: true, slug: expired, wasPublished: false, deletedBy: "Trash Admin" }),
    })]);
  });

  it("runs when an article is moved to the trash", async () => {
    await signInAs("admin");
    const expired = await trashDaysAgo(TRASH_RETENTION_DAYS + 5);
    const { slug } = await insertArticle();
    await moveToTrash(slug);
    expect(await articleRow(expired)).toBeUndefined();
    expect((await articleRow(slug))!.trashed).toBe(true);
    expect(await purgeExpiredTrash()).toBe(0);
  });
});
