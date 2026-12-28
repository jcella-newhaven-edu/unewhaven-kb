// Related guides: the editor's picks going through drafts, publishing, revisions, Duplicate and
// content transfer, and what the article page lists, against PostgreSQL with the session and
// Next.js cache calls stubbed.
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createArticle,
  duplicateArticle,
  restoreArticleRevision,
  trashArticle,
  unpublishArticle,
  updateArticle,
} from "@/lib/admin/article-actions";
import { getAdminSession, readAdminSession, type AdminSession } from "@/lib/admin/auth";
import { exportContentTransfer } from "@/lib/admin/content-transfer-export";
import { parseContentTransfer } from "@/lib/admin/content-transfer-format";
import { planContentTransfer } from "@/lib/admin/content-transfer-import";
import { getAdminArticle, listRelatedGuideOptions } from "@/lib/admin/articles";
import { getRelatedGuides } from "@/lib/data/articles";
import { queryRows } from "@/lib/postgres";
import { createArticle as insertArticle, createEditor, createTopic, uniqueSlug } from "./fixtures";

const { cacheLife, cacheTag, updateTag } = vi.hoisted(() => ({ cacheLife: vi.fn(), cacheTag: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/cache", () => ({ cacheLife, cacheTag, updateTag, revalidatePath: vi.fn() }));
vi.mock("@/lib/admin/auth", () => ({ getAdminSession: vi.fn(), readAdminSession: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((location: string) => {
    throw new Error(`redirect ${location}`);
  }),
  unstable_rethrow: vi.fn(),
}));

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

async function signInAs(role: "admin" | "editor") {
  const id = await createEditor(`Related ${role}`, role);
  const session: AdminSession = { id, displayName: `Related ${role}`, email: null, role };
  vi.mocked(readAdminSession).mockResolvedValue(session);
  vi.mocked(getAdminSession).mockResolvedValue(session);
  return id;
}

/** Runs a server action, which ends by redirecting on success. */
async function redirected(result: Promise<unknown>) {
  await expect(result).rejects.toThrow(/^redirect /);
}

const tokens = `to_char(a.updated AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "updatedToken",
  to_char(d.updated AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "draftToken"`;

async function articleTokens(slug: string) {
  const [row] = await queryRows<{ updatedToken: string; draftToken: string | null }>(
    `SELECT ${tokens} FROM articles a LEFT JOIN article_working_drafts d ON d.article_slug = a.slug WHERE a.slug = $1`,
    [slug],
  );
  return row;
}

async function editForm(slug: string, fields: Record<string, string>) {
  const { updatedToken, draftToken } = await articleTokens(slug);
  const [current] = await queryRows<{ title: string; topicSlug: string }>(
    'SELECT title, topic_slug AS "topicSlug" FROM articles WHERE slug = $1', [slug],
  );
  return form({
    originalSlug: slug, updatedToken, draftToken: draftToken ?? "", slug, title: current.title, summary: "",
    topicSlug: current.topicSlug, intent: "working-draft", ...fields,
  });
}

async function versionForm(slug: string) {
  const { updatedToken, draftToken } = await articleTokens(slug);
  return form({ slug, originalSlug: slug, updatedToken, draftToken: draftToken ?? "" });
}

const related = (...slugs: string[]) => JSON.stringify(slugs);

async function livePicks(slug: string) {
  const rows = await queryRows<{ relatedSlug: string }>(
    'SELECT related_slug AS "relatedSlug" FROM article_related_guides WHERE article_slug = $1 ORDER BY position', [slug],
  );
  return rows.map(({ relatedSlug }) => relatedSlug);
}

async function draftPicks(slug: string) {
  const [row] = await queryRows<{ relatedSlugs: string[] }>(
    'SELECT related_slugs AS "relatedSlugs" FROM article_working_drafts WHERE article_slug = $1', [slug],
  );
  return row?.relatedSlugs ?? null;
}

async function listed(slug: string) {
  return (await getRelatedGuides(slug)).map(({ slug: guide }) => guide);
}

/** Articles in one topic, each published unless told otherwise, newest last. */
async function guidesIn(topicSlug: string, count: number, prefix = "guide") {
  const slugs: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const { slug } = await insertArticle({ slug: uniqueSlug(prefix), topicSlug, title: `${prefix} ${index}` });
    await queryRows("UPDATE articles SET updated = now() - make_interval(days => $2) WHERE slug = $1", [slug, 100 - index]);
    slugs.push(slug);
  }
  return slugs;
}

async function subtopicOf(parent: string) {
  const slug = uniqueSlug("subtopic");
  await queryRows("INSERT INTO topics (slug, title, parent_slug) VALUES ($1, $2, $3)", [slug, `Subtopic ${slug}`, parent]);
  return slug;
}

const body = JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Steps." }] }] });

beforeEach(() => {
  cacheLife.mockClear();
  cacheTag.mockClear();
  updateTag.mockClear();
  vi.mocked(readAdminSession).mockReset();
  vi.mocked(getAdminSession).mockReset();
});

describe("picking related guides", () => {
  it("go through the working draft like topics, so a live article's list changes only when published", async () => {
    await signInAs("editor");
    const topicSlug = await createTopic();
    const [first, second, third] = await guidesIn(topicSlug, 3);
    const slug = uniqueSlug("picker");
    await redirected(createArticle({}, form({
      slug, title: "Picks", summary: "", topicSlug, published: "true", intent: "apply", body, relatedSlugs: related(second, first),
    })));
    expect(await livePicks(slug)).toEqual([second, first]);
    expect(await listed(slug)).toEqual([second, first]);

    // A working draft keeps the new order private.
    await redirected(updateArticle({}, await editForm(slug, { relatedSlugs: related(third, second) })));
    expect(await draftPicks(slug)).toEqual([third, second]);
    expect(await livePicks(slug)).toEqual([second, first]);
    const [draftEvent] = await queryRows<{ details: Record<string, unknown> }>(
      "SELECT details FROM audit_events WHERE entity_id = $1 AND action = 'article.draft_saved' ORDER BY id DESC LIMIT 1", [slug],
    );
    expect(draftEvent.details).toMatchObject({
      changed: ["relatedGuides"], relatedGuides: { from: [second, first], to: [third, second] },
    });

    // A form without the field, such as an older page, keeps the draft's picks.
    await redirected(updateArticle({}, await editForm(slug, { title: "Picks, renamed" })));
    expect(await draftPicks(slug)).toEqual([third, second]);

    updateTag.mockClear();
    await redirected(updateArticle({}, await editForm(slug, { title: "Picks, renamed", intent: "apply", published: "true" })));
    expect(await livePicks(slug)).toEqual([third, second]);
    expect(updateTag).toHaveBeenCalledWith("articles");
    const [published] = await queryRows<{ details: Record<string, unknown> }>(
      "SELECT details FROM audit_events WHERE entity_id = $1 AND action = 'article.published' ORDER BY id DESC LIMIT 1", [slug],
    );
    expect(published.details).toMatchObject({ relatedGuides: { from: [second, first], to: [third, second] } });
    const [revision] = await queryRows<{ relatedSlugs: string[] }>(
      'SELECT related_slugs AS "relatedSlugs" FROM article_revisions WHERE article_slug = $1 ORDER BY id DESC LIMIT 1', [slug],
    );
    expect(revision.relatedSlugs).toEqual([third, second]);

    // The editor reads the live picks and the working draft's.
    await redirected(updateArticle({}, await editForm(slug, { relatedSlugs: related() })));
    const article = await getAdminArticle(slug);
    if (!article || "trashed" in article) throw new Error("Expected the article.");
    expect(article.relatedSlugs).toEqual([third, second]);
    expect(article.workingDraft?.relatedSlugs).toEqual([]);
  });

  it("refuse more than five, the article itself, and a guide that no longer exists", async () => {
    await signInAs("editor");
    const topicSlug = await createTopic();
    const guides = await guidesIn(topicSlug, 6);
    const { slug } = await insertArticle({ topicSlug, published: false });

    expect(await updateArticle({}, await editForm(slug, { relatedSlugs: related(...guides) })))
      .toMatchObject({ fieldErrors: { relatedSlugs: "Choose up to 5 related guides." } });
    expect(await updateArticle({}, await editForm(slug, { relatedSlugs: related(slug) })))
      .toMatchObject({ fieldErrors: { relatedSlugs: "An article can’t be its own related guide." } });
    expect(await updateArticle({}, await editForm(slug, { relatedSlugs: related(guides[0], uniqueSlug("missing")) })))
      .toMatchObject({ fieldErrors: { relatedSlugs: "A related guide was deleted or renamed after this page was opened. Remove it and save, then reload the page to see the current guides." } });
    expect(await livePicks(slug)).toEqual([]);

    // Five is fine, and an unpublished article saves them straight to its own row.
    await redirected(updateArticle({}, await editForm(slug, { relatedSlugs: related(...guides.slice(0, 5)) })));
    expect(await livePicks(slug)).toEqual(guides.slice(0, 5));
  });

  it("offer every article not in the trash, plus trashed ones already picked", async () => {
    await signInAs("editor");
    const topicSlug = await createTopic();
    const { slug: draft } = await insertArticle({ topicSlug, published: false, title: "zz draft guide" });
    const { slug: trashed } = await insertArticle({ topicSlug, published: false });
    await queryRows("UPDATE articles SET deleted_at = now(), was_published = false WHERE slug = $1", [trashed]);
    const slugs = (options: { slug: string }[]) => options.map(({ slug }) => slug);
    expect(slugs(await listRelatedGuideOptions())).toContain(draft);
    expect(slugs(await listRelatedGuideOptions())).not.toContain(trashed);
    expect((await listRelatedGuideOptions([trashed])).find(({ slug }) => slug === trashed)).toMatchObject({ trashed: true });
  });

  it("are restored with a revision and copied by Duplicate", async () => {
    await signInAs("editor");
    const topicSlug = await createTopic();
    const [first, second] = await guidesIn(topicSlug, 2);
    const { slug } = await insertArticle({ topicSlug, published: false });
    await redirected(updateArticle({}, await editForm(slug, { relatedSlugs: related(first, second) })));
    const [withPicks] = await queryRows<{ id: string }>(
      "SELECT id::text FROM article_revisions WHERE article_slug = $1 ORDER BY id DESC LIMIT 1", [slug],
    );
    // Keep the next save from merging into this revision, as saves an hour apart wouldn't.
    await queryRows("UPDATE article_revisions SET mergeable = false WHERE id = $1", [withPicks.id]);
    await redirected(updateArticle({}, await editForm(slug, { title: "Changed", relatedSlugs: related() })));
    expect(await livePicks(slug)).toEqual([]);

    await redirected(restoreArticleRevision({}, form({ ...Object.fromEntries(await versionForm(slug)), revisionId: withPicks.id })));
    expect(await livePicks(slug)).toEqual([first, second]);

    await redirected(duplicateArticle({}, await versionForm(slug)));
    expect(await livePicks(`${slug}-copy`)).toEqual([first, second]);
  });

  it("follow a picked guide that is renamed, in the live list, working drafts and revisions", async () => {
    await signInAs("editor");
    const topicSlug = await createTopic();
    const [target] = await guidesIn(topicSlug, 1);
    const { slug } = await insertArticle({ topicSlug });
    await redirected(updateArticle({}, await editForm(slug, { relatedSlugs: related(target), intent: "apply", published: "true" })));
    await redirected(updateArticle({}, await editForm(slug, { relatedSlugs: related(target), title: "Draft title" })));

    const renamed = uniqueSlug("renamed");
    updateTag.mockClear();
    await redirected(updateArticle({}, await editForm(target, { slug: renamed, intent: "apply", published: "true" })));
    // Publishing the rename refreshes every article page's cached list.
    expect(updateTag).toHaveBeenCalledWith("articles");
    expect(await livePicks(slug)).toEqual([renamed]);
    expect(await draftPicks(slug)).toEqual([renamed]);
    const revisions = await queryRows<{ relatedSlugs: string[] }>(
      'SELECT related_slugs AS "relatedSlugs" FROM article_revisions WHERE article_slug = $1 AND related_slugs <> \'{}\'', [slug],
    );
    expect(revisions.every(({ relatedSlugs }) => relatedSlugs.join() === renamed)).toBe(true);
    expect(await listed(slug)).toEqual([renamed]);
  });

  it("save a form opened before a picked guide was renamed, following its old URL", async () => {
    await signInAs("editor");
    const topicSlug = await createTopic();
    const [target, other] = await guidesIn(topicSlug, 2);
    const { slug } = await insertArticle({ topicSlug });
    await redirected(updateArticle({}, await editForm(slug, { relatedSlugs: related(target), intent: "apply", published: "true" })));

    // An editor opens the article; meanwhile someone renames and publishes the picked guide, which
    // leaves the open form's tokens current but its picks naming the old slug.
    const stale = await editForm(slug, { relatedSlugs: related(target), title: "Edited while renamed" });
    const renamed = uniqueSlug("renamed");
    await redirected(updateArticle({}, await editForm(target, { slug: renamed, intent: "apply", published: "true" })));

    await redirected(updateArticle({}, stale));
    expect(await draftPicks(slug)).toEqual([renamed]);
    expect(await livePicks(slug)).toEqual([renamed]);

    // The old and new slugs together are one guide, saved once.
    await redirected(updateArticle({}, await editForm(slug, { relatedSlugs: related(other, target, renamed) })));
    expect(await draftPicks(slug)).toEqual([other, renamed]);

    // A guide renamed before it was ever published leaves no old URL, so the save is refused with
    // a message that says it may have been renamed, and nothing changes.
    const { slug: draftGuide } = await insertArticle({ topicSlug, published: false });
    await redirected(updateArticle({}, await editForm(slug, { relatedSlugs: related(draftGuide) })));
    const staleDraftPick = await editForm(slug, { relatedSlugs: related(draftGuide), title: "Edited again" });
    await redirected(updateArticle({}, await editForm(draftGuide, { slug: uniqueSlug("renamed-draft") })));
    expect(await updateArticle({}, staleDraftPick)).toMatchObject({
      fieldErrors: { relatedSlugs: expect.stringMatching(/^A related guide was deleted or renamed after this page was opened\./) },
    });
  });
});

describe("the Related guides list", () => {
  it("shows the picks in order, leaving out drafts and trashed guides, and is cached tagged for article changes", async () => {
    const topicSlug = await createTopic();
    const [live, unpublished, trashed, later] = await guidesIn(topicSlug, 4);
    const { slug } = await insertArticle({ topicSlug });
    await queryRows("UPDATE articles SET published = false WHERE slug = $1", [unpublished]);
    await queryRows("UPDATE articles SET published = false, deleted_at = now(), was_published = true WHERE slug = $1", [trashed]);
    await queryRows(
      `INSERT INTO article_related_guides (article_slug, related_slug, position)
       VALUES ($1, $2, 1), ($1, $3, 2), ($1, $4, 3), ($1, $5, 4)`,
      [slug, unpublished, later, trashed, live],
    );
    expect(await listed(slug)).toEqual([later, live]);
    expect(cacheLife).toHaveBeenCalledWith("days");
    expect(cacheTag).toHaveBeenCalledWith("articles", "topics", `article:${slug}`);

    // Publishing a picked draft adds it in its place.
    await queryRows("UPDATE articles SET published = true WHERE slug = $1", [unpublished]);
    expect(await listed(slug)).toEqual([unpublished, later, live]);
  });

  it("falls back to recently updated guides in the same subtopic, then anywhere in its top-level topic", async () => {
    const root = await createTopic();
    const subtopic = await subtopicOf(root);
    const sibling = await subtopicOf(root);
    const elsewhere = await createTopic();
    const [olderSame, newerSame] = await guidesIn(subtopic, 2, "same");
    const [inRoot] = await guidesIn(root, 1, "root");
    const [inSibling] = await guidesIn(sibling, 1, "sibling");
    await guidesIn(elsewhere, 1, "elsewhere");
    const { slug: hidden } = await insertArticle({ topicSlug: subtopic, published: false });
    const { slug } = await insertArticle({ topicSlug: subtopic });
    // Newest in the top-level topic, yet after both guides in the subtopic.
    await queryRows("UPDATE articles SET updated = now() WHERE slug = $1", [inRoot]);
    await queryRows("UPDATE articles SET updated = now() - interval '1 hour' WHERE slug = $1", [inSibling]);

    expect(await listed(slug)).toEqual([newerSame, olderSame, inRoot, inSibling]);
    expect(await listed(slug)).not.toContain(hidden);

    // An additional topic counts as being in it.
    const [extra] = await guidesIn(elsewhere, 1, "extra");
    await queryRows("INSERT INTO article_topics (article_slug, topic_slug) VALUES ($1, $2)", [extra, subtopic]);
    await queryRows("UPDATE articles SET updated = now() - interval '30 minutes' WHERE slug = $1", [extra]);
    expect(await listed(slug)).toEqual([extra, newerSame, olderSame, inRoot, inSibling]);

    // Up to five.
    await guidesIn(subtopic, 4, "more");
    expect(await listed(slug)).toHaveLength(5);
  });

  it("falls back when no picked guide can be shown, and is empty with nothing nearby", async () => {
    const topicSlug = await createTopic();
    const [nearby] = await guidesIn(topicSlug, 1);
    const { slug: draft } = await insertArticle({ topicSlug: await createTopic(), published: false });
    const { slug } = await insertArticle({ topicSlug });
    await queryRows("INSERT INTO article_related_guides (article_slug, related_slug, position) VALUES ($1, $2, 1)", [slug, draft]);
    expect(await listed(slug)).toEqual([nearby]);

    const { slug: alone } = await insertArticle({ topicSlug: await createTopic() });
    expect(await listed(alone)).toEqual([]);
    // An unpublished article lists nothing.
    await queryRows("UPDATE articles SET published = false WHERE slug = $1", [slug]);
    expect(await listed(slug)).toEqual([]);
  });

  it("is refreshed when a picked guide is unpublished or moved to the trash", async () => {
    await signInAs("admin");
    const topicSlug = await createTopic();
    const [first, second] = await guidesIn(topicSlug, 2);
    const { slug } = await insertArticle({ topicSlug: await createTopic() });
    await queryRows(
      "INSERT INTO article_related_guides (article_slug, related_slug, position) VALUES ($1, $2, 1), ($1, $3, 2)", [slug, first, second],
    );
    expect(await listed(slug)).toEqual([first, second]);

    updateTag.mockClear();
    await redirected(unpublishArticle({}, await versionForm(first)));
    expect(updateTag).toHaveBeenCalledWith("articles");
    expect(await listed(slug)).toEqual([second]);

    updateTag.mockClear();
    await redirected(trashArticle({}, await versionForm(second)));
    expect(updateTag).toHaveBeenCalledWith("articles");
    // With no pick left to show, the list falls back to guides in the article's own topic: none.
    expect(await listed(slug)).toEqual([]);
    // The picks stay, so restoring and publishing a guide brings it back.
    expect(await livePicks(slug)).toEqual([first, second]);
  });
});

describe("content transfer", () => {
  it("round-trips related guides in order and leaves out ones that name no article here", async () => {
    const admin = await signInAs("admin");
    const topicSlug = await createTopic();
    const [first, second] = await guidesIn(topicSlug, 2);
    const { slug: outside } = await insertArticle({ topicSlug: await createTopic() });
    const { slug: trashed } = await insertArticle({ topicSlug: await createTopic(), published: false });
    await queryRows("UPDATE articles SET deleted_at = now(), was_published = false WHERE slug = $1", [trashed]);
    const { slug } = await insertArticle({ topicSlug });
    await queryRows(
      "INSERT INTO article_related_guides (article_slug, related_slug, position) VALUES ($1, $2, 1), ($1, $3, 2), ($1, $4, 3), ($1, $5, 4)",
      [slug, second, outside, trashed, first],
    );

    const exported = await exportContentTransfer("topic", topicSlug, admin);
    if (!("json" in exported)) throw new Error(exported.error);
    const file = JSON.parse(exported.json) as { articles: { slug: string; relatedSlugs: string[] }[] };
    // Guides outside the topic are named, and so are ones in the trash, which imports keep.
    expect(file.articles.find((article) => article.slug === slug)?.relatedSlugs).toEqual([second, outside, trashed, first]);

    const importFile = async (relatedSlugs: string[]) => {
      const articles = file.articles.map((article) => article.slug === slug ? { ...article, relatedSlugs } : article);
      const parsed = parseContentTransfer(JSON.stringify({ ...file, articles }));
      if ("issues" in parsed) throw new Error(parsed.issues.join("\n"));
      const preview = await planContentTransfer(parsed.data, "update", admin, "0".repeat(64));
      if (!("token" in preview) || !preview.token) throw new Error(JSON.stringify(preview));
      return planContentTransfer(parsed.data, "update", admin, "0".repeat(64), preview.token);
    };

    // Importing the export into the same site changes nothing and keeps the trashed pick, so
    // restoring that guide brings it back.
    expect(await importFile([second, outside, trashed, first])).toMatchObject({ summary: { articles: { updated: 0, skipped: 3 } } });
    expect(await livePicks(slug)).toEqual([second, outside, trashed, first]);

    // A missing guide is left out instead of refusing the file, an old URL leads to its article,
    // and the order is the file's.
    const oldUrl = uniqueSlug("old-url");
    await queryRows("INSERT INTO article_slug_redirects (old_slug, article_slug) VALUES ($1, $2)", [oldUrl, outside]);
    expect(await importFile([first, uniqueSlug("missing"), oldUrl])).toMatchObject({ summary: { articles: { updated: 1 } } });
    expect(await livePicks(slug)).toEqual([first, outside]);
    const [revision] = await queryRows<{ relatedSlugs: string[] }>(
      'SELECT related_slugs AS "relatedSlugs" FROM article_revisions WHERE article_slug = $1 ORDER BY id DESC LIMIT 1', [slug],
    );
    expect(revision.relatedSlugs).toEqual([first, outside]);
    // Importing the same file again skips it: the missing guide doesn't count as a change.
    expect(await importFile([first, uniqueSlug("missing"), oldUrl])).toMatchObject({ summary: { articles: { updated: 0, skipped: 3 } } });

    // A guide that is new in the same file is linked, even though it doesn't exist yet.
    const newSlug = uniqueSlug("new-guide");
    const withNew = {
      ...file,
      articles: [
        ...file.articles.map((article) => article.slug === slug ? { ...article, relatedSlugs: [newSlug] } : article),
        { ...file.articles.find((article) => article.slug === first)!, slug: newSlug, relatedSlugs: [] },
      ],
    };
    const parsed = parseContentTransfer(JSON.stringify(withNew));
    if ("issues" in parsed) throw new Error(parsed.issues.join("\n"));
    const preview = await planContentTransfer(parsed.data, "update", admin, "0".repeat(64));
    if (!("token" in preview) || !preview.token) throw new Error(JSON.stringify(preview));
    await planContentTransfer(parsed.data, "update", admin, "0".repeat(64), preview.token);
    expect(await livePicks(slug)).toEqual([newSlug]);
  });
});
