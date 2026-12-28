// Duplicate, run against PostgreSQL with the session and Next.js cache calls stubbed: what a copy
// takes from its source, and what it must never take (review state, owner, history, old URLs).
import { randomUUID } from "node:crypto";
import type { JSONContent } from "@tiptap/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { redirect } from "next/navigation";
import { duplicateArticle } from "@/lib/admin/article-actions";
import { readAdminSession, type AdminSession } from "@/lib/admin/auth";
import type { AdminRole } from "@/lib/admin/roles";
import { queryRows } from "@/lib/postgres";
import { createArticle as insertArticle, createTopic, paragraph, revisions, uniqueSlug } from "./fixtures";

vi.mock("@/lib/admin/auth", () => ({ readAdminSession: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

const tenant = randomUUID();
const versionFormat = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;
const staleArticle = { error: "This article changed or was removed. Reload the page before trying again." };

async function signIn(role: AdminRole, name = `Duplicating ${role}`): Promise<AdminSession> {
  const [row] = await queryRows<{ id: string }>(
    `INSERT INTO admin_accounts (tenant_id, object_id, display_name, role)
     VALUES ($1, gen_random_uuid(), $2, $3) RETURNING id::text`,
    [tenant, name, role],
  );
  const session = { id: row.id, displayName: name, email: null, role };
  vi.mocked(readAdminSession).mockResolvedValue(session);
  return session;
}

beforeEach(() => {
  vi.mocked(readAdminSession).mockReset();
  vi.mocked(redirect).mockReset();
});

/** A successful action ends by redirecting with a notice; a failure returns its state. */
async function run(result: Promise<unknown>) {
  const state = await result;
  return state ?? { redirectedTo: vi.mocked(redirect).mock.lastCall?.[0] };
}

async function tokens(slug: string) {
  const [row] = await queryRows<{ updatedToken: string; draftToken: string | null }>(
    `SELECT to_char(a.updated AT TIME ZONE 'UTC', ${versionFormat}) AS "updatedToken",
            to_char(d.updated AT TIME ZONE 'UTC', ${versionFormat}) AS "draftToken"
     FROM articles a LEFT JOIN article_working_drafts d ON d.article_slug = a.slug WHERE a.slug = $1`,
    [slug],
  );
  return row;
}

async function duplicateForm(slug: string, override: Partial<{ updatedToken: string; draftToken: string }> = {}) {
  const current = await tokens(slug);
  const form = new FormData();
  form.set("slug", slug);
  form.set("updatedToken", override.updatedToken ?? current.updatedToken);
  form.set("draftToken", override.draftToken ?? current.draftToken ?? "");
  return form;
}

type Copy = {
  slug: string;
  title: string;
  summary: string;
  topicSlug: string;
  topicSlugs: string[];
  body: JSONContent;
  bodyText: string;
  published: boolean;
  publishedAt: Date | null;
  authorId: string | null;
  lastEditorId: string | null;
  ownerId: string | null;
  reviewDueOn: string | null;
  lastReviewedAt: Date | null;
  lastReviewerId: string | null;
};

async function stored(slug: string) {
  const [row] = await queryRows<Copy>(
    `SELECT a.slug, a.title, a.summary, a.topic_slug AS "topicSlug",
            ARRAY(SELECT m.topic_slug FROM article_topic_memberships m WHERE m.article_slug = a.slug
                  ORDER BY (m.topic_slug = a.topic_slug) DESC, m.topic_slug) AS "topicSlugs",
            a.body, a.body_text AS "bodyText", a.published, a.published_at AS "publishedAt",
            a.author_id::text AS "authorId", a.last_editor_id::text AS "lastEditorId", a.owner_id::text AS "ownerId",
            to_char(a.review_due_on, 'YYYY-MM-DD') AS "reviewDueOn", a.last_reviewed_at AS "lastReviewedAt",
            a.last_reviewer_id::text AS "lastReviewerId"
     FROM articles a WHERE a.slug = $1`,
    [slug],
  );
  return row;
}

async function count(sql: string, slug: string) {
  const [row] = await queryRows<{ count: number }>(`SELECT count(*)::int AS count FROM ${sql}`, [slug]);
  return row.count;
}

/**
 * A published source with everything a copy must leave behind: an additional topic, a review owner
 * and due date, a last review, revisions, an old URL, a review request and feedback.
 */
async function busySource(editor: AdminSession) {
  const topicSlug = await createTopic();
  const extra = await createTopic();
  const { slug } = await insertArticle({ topicSlug, title: "Connect to the VPN", bodyText: "Live body" });
  await queryRows("UPDATE articles SET summary = 'Live summary' WHERE slug = $1", [slug]);
  await queryRows("INSERT INTO article_topics (article_slug, topic_slug) VALUES ($1, $2), ($1, $3)", [slug, topicSlug, extra]);
  await queryRows(
    `UPDATE articles SET owner_id = $2, review_due_on = '2030-01-01', last_reviewed_at = statement_timestamp(),
                         last_reviewer_id = $2, author_id = $2, last_editor_id = $2, published_at = statement_timestamp()
     WHERE slug = $1`,
    [slug, editor.id],
  );
  await queryRows(
    `INSERT INTO article_revisions (article_slug, slug, title, summary, topic_slug, topic_slugs, body, body_text, kind, published, editor_id)
     VALUES ($1, $1, 'Old title', '', $2, ARRAY[$2], $3::jsonb, 'Old body', 'published', true, $4)`,
    [slug, topicSlug, JSON.stringify(paragraph("Old body")), editor.id],
  );
  const oldSlug = uniqueSlug("old-vpn");
  await queryRows("INSERT INTO article_slug_redirects (old_slug, article_slug) VALUES ($1, $2)", [oldSlug, slug]);
  await queryRows("INSERT INTO article_review_requests (article_slug, submitted_by) VALUES ($1, $2)", [slug, editor.id]);
  return { slug, topicSlug, extra, oldSlug };
}

async function addWorkingDraft(slug: string, topicSlugs: string[], editorId: string, body = paragraph("Draft body")) {
  await queryRows(
    `INSERT INTO article_working_drafts
       (article_slug, slug, title, summary, topic_slug, topic_slugs, body, body_text, updated, last_editor_id, sole_editor_id)
     VALUES ($1, $1, 'VPN on a phone', 'Draft summary', $2, $3, $4::jsonb, 'Draft body', statement_timestamp(), $5, $5)`,
    [slug, topicSlugs[0], topicSlugs, JSON.stringify(body), editorId],
  );
}

describe("duplicateArticle", () => {
  it("copies the published version into a private draft that starts its own history", async () => {
    const editor = await signIn("editor");
    const source = await busySource(editor);
    const copier = await signIn("editor", "Copying Editor");

    const result = await run(duplicateArticle({}, await duplicateForm(source.slug)));
    const copySlug = `${source.slug}-copy`;
    expect(result).toEqual({ redirectedTo: `/admin/articles/${copySlug}?saved=duplicated` });

    expect(await stored(copySlug)).toMatchObject({
      slug: copySlug,
      title: "Connect to the VPN (copy)",
      summary: "Live summary",
      topicSlug: source.topicSlug,
      topicSlugs: [source.topicSlug, source.extra],
      body: paragraph("Live body"),
      bodyText: "Live body",
      published: false,
      publishedAt: null,
      authorId: copier.id,
      lastEditorId: copier.id,
      ownerId: null,
      reviewDueOn: null,
      lastReviewedAt: null,
      lastReviewerId: null,
    });
    // One revision of its own; none of the source's history, old URLs, review request or working draft.
    expect((await revisions(copySlug)).map(({ kind, title, editorId }) => ({ kind, title, editorId })))
      .toEqual([{ kind: "draft", title: "Connect to the VPN (copy)", editorId: copier.id }]);
    expect(await count("article_slug_redirects WHERE article_slug = $1", copySlug)).toBe(0);
    expect(await count("article_review_requests WHERE article_slug = $1", copySlug)).toBe(0);
    expect(await count("article_working_drafts WHERE article_slug = $1", copySlug)).toBe(0);

    // The source is untouched.
    expect(await stored(source.slug)).toMatchObject({ published: true, ownerId: editor.id, reviewDueOn: "2030-01-01" });
    expect(await count("article_slug_redirects WHERE article_slug = $1", source.slug)).toBe(1);
    expect(await count("article_review_requests WHERE article_slug = $1", source.slug)).toBe(1);
  });

  it("copies the working draft when there is one, and records the source on Activity", async () => {
    const editor = await signIn("editor");
    const source = await busySource(editor);
    const draftTopic = await createTopic();
    await addWorkingDraft(source.slug, [draftTopic, source.topicSlug], editor.id);

    expect(await run(duplicateArticle({}, await duplicateForm(source.slug))))
      .toEqual({ redirectedTo: `/admin/articles/${source.slug}-copy?saved=duplicated` });
    expect(await stored(`${source.slug}-copy`)).toMatchObject({
      title: "VPN on a phone (copy)",
      summary: "Draft summary",
      topicSlug: draftTopic,
      topicSlugs: [draftTopic, source.topicSlug],
      body: paragraph("Draft body"),
      published: false,
    });

    const [event] = await queryRows<{ action: string; entityLabel: string; actorId: string; details: Record<string, unknown> }>(
      `SELECT action, entity_label AS "entityLabel", actor_id::text AS "actorId", details FROM audit_events
       WHERE entity_type = 'article' AND entity_id = $1`,
      [`${source.slug}-copy`],
    );
    expect(event).toMatchObject({
      action: "article.duplicated",
      entityLabel: "VPN on a phone (copy)",
      actorId: editor.id,
      details: {
        sourceSlug: source.slug,
        sourceTitle: "Connect to the VPN",
        copied: "working-draft",
        revisionId: expect.any(String),
        topics: [draftTopic, source.topicSlug],
      },
    });
  });

  it("takes the next free URL, skipping articles and redirects that use one", async () => {
    await signIn("editor");
    const { slug } = await insertArticle({ published: false });
    await insertArticle({ slug: `${slug}-copy` });
    const other = await insertArticle();
    await queryRows("INSERT INTO article_slug_redirects (old_slug, article_slug) VALUES ($1, $2)", [`${slug}-copy-2`, other.slug]);

    expect(await run(duplicateArticle({}, await duplicateForm(slug))))
      .toEqual({ redirectedTo: `/admin/articles/${slug}-copy-3?saved=duplicated` });
    expect(await run(duplicateArticle({}, await duplicateForm(slug))))
      .toEqual({ redirectedTo: `/admin/articles/${slug}-copy-4?saved=duplicated` });
  });

  it("shares uploaded images by ID, and refuses one that is gone", async () => {
    const editor = await signIn("editor");
    const [image] = await queryRows<{ id: string }>(
      "INSERT INTO article_images (content_type, content) VALUES ('image/png', '\\x89504e47'::bytea) RETURNING id::text",
    );
    const withImage = (id: string): JSONContent => ({
      type: "doc",
      content: [{ type: "image", attrs: { src: `/api/article-images/${id}`, alt: "Screenshot" } }],
    });
    const { slug, topicSlug } = await insertArticle({ body: withImage(image.id), bodyText: "Screenshot" });
    expect(await run(duplicateArticle({}, await duplicateForm(slug)))).toMatchObject({ redirectedTo: expect.any(String) });
    expect((await stored(`${slug}-copy`)).body).toEqual(withImage(image.id));
    expect(await count("article_images WHERE id = $1::uuid", image.id)).toBe(1);

    await addWorkingDraft(slug, [topicSlug], editor.id, withImage(randomUUID()));
    expect(await run(duplicateArticle({}, await duplicateForm(slug)))).toEqual({
      error: "This article uses an uploaded image that is no longer available. Remove it from the article, then duplicate it again.",
    });
    expect(await count("articles WHERE slug = $1", `${slug}-copy-2`)).toBe(0);
  });

  it("refuses when the article or its working draft changed since the dialog described it", async () => {
    const editor = await signIn("editor");
    const { slug, topicSlug } = await insertArticle();
    const before = await duplicateForm(slug);
    await addWorkingDraft(slug, [topicSlug], editor.id);
    expect(await run(duplicateArticle({}, before))).toEqual(staleArticle);
    expect(await run(duplicateArticle({}, await duplicateForm(slug, { updatedToken: "2000-01-01T00:00:00.000000Z" }))))
      .toEqual(staleArticle);
    expect(await count("articles WHERE slug LIKE $1 || '-copy%'", slug)).toBe(0);
  });

  it("refuses an article in the trash or one that doesn't exist", async () => {
    const editor = await signIn("admin");
    const { slug } = await insertArticle({ published: false });
    const form = await duplicateForm(slug);
    await queryRows(
      "UPDATE articles SET deleted_at = statement_timestamp(), deleted_by = $2, was_published = false WHERE slug = $1",
      [slug, editor.id],
    );
    expect(await run(duplicateArticle({}, form))).toEqual({ error: expect.stringContaining("trash") });

    form.set("slug", uniqueSlug("missing"));
    expect(await run(duplicateArticle({}, form))).toEqual(staleArticle);
  });

  it("lets student workers duplicate, since the copy is a private draft, and refuses anyone signed out", async () => {
    const student = await signIn("student_worker");
    const { slug } = await insertArticle({ title: "Print from a laptop" });
    expect(await run(duplicateArticle({}, await duplicateForm(slug))))
      .toEqual({ redirectedTo: `/admin/articles/${slug}-copy?saved=duplicated` });
    expect(await stored(`${slug}-copy`)).toMatchObject({ published: false, authorId: student.id, title: "Print from a laptop (copy)" });
    expect(await count("article_review_requests WHERE article_slug = $1", `${slug}-copy`)).toBe(0);

    vi.mocked(readAdminSession).mockResolvedValue(null);
    expect(await run(duplicateArticle({}, await duplicateForm(slug))))
      .toEqual({ error: "Sign in with an editorial account to change articles.", signInRequired: true });
    expect(await count("articles WHERE slug = $1", `${slug}-copy-2`)).toBe(0);
  });
});
