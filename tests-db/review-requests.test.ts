// Student workers' review requests: submitting, saving while awaiting review, withdrawing,
// returning with a note and publishing, run against PostgreSQL with the session and Next.js cache
// calls stubbed. Also the actions student workers may not take.
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { redirect } from "next/navigation";
import {
  createArticle,
  discardWorkingDraft,
  restoreArticleRevision,
  unpublishArticle,
  updateArticle,
} from "@/lib/admin/article-actions";
import { listAdminArticles, listArticleOwners } from "@/lib/admin/articles";
import { getAdminSession, readAdminSession, type AdminSession } from "@/lib/admin/auth";
import { markArticleReviewed } from "@/lib/admin/review-actions";
import { returnReviewRequest, withdrawReviewRequest } from "@/lib/admin/review-request-actions";
import type { AdminRole } from "@/lib/admin/roles";
import { createTopic as createTopicAction } from "@/lib/admin/topic-actions";
import { queryRows } from "@/lib/postgres";
import { createArticle as insertArticle, createTopic, paragraph, revisions, uniqueSlug } from "./fixtures";

vi.mock("@/lib/admin/auth", () => ({ readAdminSession: vi.fn(), getAdminSession: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn(), RedirectType: { replace: "replace" } }));

const tenant = randomUUID();
const studentDiscardForbidden =
  "Student workers can discard only working drafts that they started and nobody else has saved. Ask an editor or administrator to discard this one.";
const versionFormat = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;

async function account(name: string, role: AdminRole): Promise<AdminSession> {
  const [row] = await queryRows<{ id: string }>(
    `INSERT INTO admin_accounts (tenant_id, object_id, display_name, role)
     VALUES ($1, gen_random_uuid(), $2, $3) RETURNING id::text`,
    [tenant, name, role],
  );
  return { id: row.id, displayName: name, email: null, role };
}

function signIn(session: AdminSession) {
  vi.mocked(readAdminSession).mockResolvedValue(session);
  vi.mocked(getAdminSession).mockResolvedValue(session);
}

beforeEach(() => {
  vi.mocked(readAdminSession).mockReset();
  vi.mocked(getAdminSession).mockReset();
  vi.mocked(redirect).mockReset();
});

/** A successful action ends by redirecting with a notice; a failure returns its state. */
async function run(result: Promise<unknown>) {
  const state = await result;
  return state ?? { redirectedTo: vi.mocked(redirect).mock.lastCall?.[0] };
}

async function tokens(slug: string) {
  const [row] = await queryRows<{ updatedToken: string; draftToken: string | null; reviewToken: string }>(
    `SELECT to_char(a.updated AT TIME ZONE 'UTC', ${versionFormat}) AS "updatedToken",
            to_char(d.updated AT TIME ZONE 'UTC', ${versionFormat}) AS "draftToken",
            a.review_version::text AS "reviewToken"
     FROM articles a LEFT JOIN article_working_drafts d ON d.article_slug = a.slug WHERE a.slug = $1`,
    [slug],
  );
  return row;
}

async function request(slug: string) {
  const [row] = await queryRows<{ submittedBy: string | null; returnedBy: string | null; note: string | null; token: string }>(
    `SELECT submitted_by::text AS "submittedBy", returned_by::text AS "returnedBy", return_note AS note,
            to_char(COALESCE(returned_at, submitted_at) AT TIME ZONE 'UTC', ${versionFormat}) AS token
     FROM article_review_requests WHERE article_slug = $1`,
    [slug],
  );
  return row ?? null;
}

async function events(slug: string) {
  return queryRows<{ action: string; actorRole: string | null; details: Record<string, unknown> }>(
    `SELECT action, actor_role AS "actorRole", details FROM audit_events
     WHERE entity_type = 'article' AND entity_id = $1 ORDER BY id`,
    [slug],
  );
}

/** The editor's form for an existing article, as last loaded, plus whatever the test sets. */
async function editForm(slug: string, topicSlug: string, fields: Record<string, string> = {}) {
  const current = await tokens(slug);
  const [article] = await queryRows<{ title: string }>("SELECT title FROM articles WHERE slug = $1", [slug]);
  const form = new FormData();
  const values: Record<string, string> = {
    originalSlug: slug,
    updatedToken: current.updatedToken,
    draftToken: current.draftToken ?? "",
    slug,
    title: article.title,
    summary: "",
    topicSlug,
    intent: "working-draft",
    body: JSON.stringify(paragraph(`Body of ${slug}`)),
    ...fields,
  };
  for (const [name, value] of Object.entries(values)) form.set(name, value);
  return form;
}

function newArticleForm(topicSlug: string, fields: Record<string, string> = {}) {
  const form = new FormData();
  const values: Record<string, string> = {
    slug: uniqueSlug("submitted"),
    title: "A student's guide",
    summary: "",
    topicSlug,
    intent: "submit-review",
    body: JSON.stringify(paragraph("First draft")),
    ...fields,
  };
  for (const [name, value] of Object.entries(values)) form.set(name, value);
  return { form, slug: values.slug };
}

function requestForm(slug: string, token: string, note?: string) {
  const form = new FormData();
  form.set("slug", slug);
  form.set("requestToken", token);
  if (note !== undefined) form.set("note", note);
  return form;
}

async function liveArticleSubmittedBy(student: AdminSession, text = "Student changes") {
  const { slug, topicSlug } = await insertArticle({ published: true, bodyText: "Live body" });
  signIn(student);
  const result = await run(updateArticle({}, await editForm(slug, topicSlug, {
    intent: "submit-review",
    body: JSON.stringify(paragraph(text)),
  })));
  expect(result).toEqual({ redirectedTo: `/admin/articles/${slug}?saved=submitted` });
  return { slug, topicSlug };
}

describe("submitting for review", () => {
  it("creates a new article as a draft awaiting review", async () => {
    const student = await account("Sam Student", "student_worker");
    signIn(student);
    const topic = await createTopic();
    const { form, slug } = newArticleForm(topic);

    expect(await run(createArticle({}, form))).toEqual({ redirectedTo: `/admin/articles/${slug}?saved=submitted` });
    const [article] = await queryRows<{ published: boolean; authorId: string }>(
      'SELECT published, author_id::text AS "authorId" FROM articles WHERE slug = $1', [slug],
    );
    expect(article).toEqual({ published: false, authorId: student.id });
    expect(await request(slug)).toMatchObject({ submittedBy: student.id, returnedBy: null, note: null });
    expect((await events(slug)).map(({ action, actorRole, details }) => [action, actorRole, details.resubmitted ?? null]))
      .toEqual([["article.created", "student_worker", null], ["article.review_requested", "student_worker", false]]);
  });

  it("saves a live article's changes as a working draft awaiting review, leaving the live version alone", async () => {
    const student = await account("Sam Student", "student_worker");
    const { slug, topicSlug } = await liveArticleSubmittedBy(student);
    const [live] = await queryRows<{ bodyText: string; published: boolean }>(
      'SELECT body_text AS "bodyText", published FROM articles WHERE slug = $1', [slug],
    );
    expect(live).toEqual({ bodyText: "Live body", published: true });
    expect((await tokens(slug)).draftToken).not.toBeNull();
    const submitted = await request(slug);
    expect(submitted?.submittedBy).toBe(student.id);

    // Saving more changes keeps it awaiting review, and the reviewer sees the latest version.
    expect(await run(updateArticle({}, await editForm(slug, topicSlug, { body: JSON.stringify(paragraph("Second pass")) }))))
      .toEqual({ redirectedTo: `/admin/articles/${slug}?saved=working-draft` });
    expect(await request(slug)).toEqual(submitted);
    const [draft] = await queryRows<{ bodyText: string }>(
      'SELECT body_text AS "bodyText" FROM article_working_drafts WHERE article_slug = $1', [slug],
    );
    expect(draft.bodyText).toBe("Second pass");

    const editor = await account("Pat Editor", "editor");
    signIn(editor);
    const listed = (await listAdminArticles()).find((article) => article.slug === slug);
    expect(listed?.reviewRequest).toMatchObject({ submitterName: "Sam Student", returnedAt: null, submittedByMe: false });
  });

  it("refuses to submit a live article with nothing changed", async () => {
    const student = await account("Sam Student", "student_worker");
    signIn(student);
    const { slug, topicSlug } = await insertArticle({ published: true });
    const form = await editForm(slug, topicSlug, { intent: "submit-review" });
    form.delete("body");
    expect(await run(updateArticle({}, form))).toEqual({ error: "Save a change to the article before submitting it for review." });
    expect(await request(slug)).toBeNull();
  });

  it("submits an unchanged draft, since publishing it is the change", async () => {
    const student = await account("Sam Student", "student_worker");
    signIn(student);
    const { slug, topicSlug } = await insertArticle({ published: false });
    const form = await editForm(slug, topicSlug, { intent: "submit-review" });
    form.delete("body");
    expect(await run(updateArticle({}, form))).toEqual({ redirectedTo: `/admin/articles/${slug}?saved=submitted` });
    expect(await request(slug)).toMatchObject({ submittedBy: student.id });
  });

  it("is for student workers only: editors and administrators publish", async () => {
    const editor = await account("Pat Editor", "editor");
    signIn(editor);
    const { slug, topicSlug } = await insertArticle({ published: false });
    expect(await run(updateArticle({}, await editForm(slug, topicSlug, { intent: "submit-review" }))))
      .toEqual({ error: "Editors and administrators publish changes themselves. Use Review and publish instead." });
    expect(await request(slug)).toBeNull();
  });
});

describe("withdrawing", () => {
  it("lets the student worker who submitted withdraw, with a current token only", async () => {
    const student = await account("Sam Student", "student_worker");
    const { slug } = await liveArticleSubmittedBy(student);
    const { token } = (await request(slug))!;

    const other = await account("Alex Student", "student_worker");
    signIn(other);
    expect(await run(withdrawReviewRequest({}, requestForm(slug, token))))
      .toEqual({ error: "Only the person who submitted these changes can withdraw them." });

    signIn(student);
    expect(await run(withdrawReviewRequest({}, requestForm(slug, "2000-01-01T00:00:00.000000Z"))))
      .toEqual({ error: "This submission changed or was withdrawn. Reload the page before trying again." });
    expect(await run(withdrawReviewRequest({}, requestForm(slug, token))))
      .toEqual({ redirectedTo: `/admin/articles/${slug}?saved=withdrawn` });
    expect(await request(slug)).toBeNull();
    // The working draft stays.
    expect((await tokens(slug)).draftToken).not.toBeNull();
    expect((await events(slug)).at(-1)).toMatchObject({ action: "article.review_withdrawn", actorRole: "student_worker" });
  });
});

describe("returning with a note", () => {
  it("is for editors and administrators, needs a note, and keeps the note out of the audit log", async () => {
    const student = await account("Sam Student", "student_worker");
    const { slug, topicSlug } = await liveArticleSubmittedBy(student);
    const { token } = (await request(slug))!;

    signIn(student);
    expect(await run(returnReviewRequest({}, requestForm(slug, token, "Looks fine"))))
      .toEqual({ error: "Only editors and administrators can return submissions." });

    const editor = await account("Pat Editor", "editor");
    signIn(editor);
    expect(await run(returnReviewRequest({}, requestForm(slug, token, "   "))))
      .toEqual({ fieldErrors: { note: "Enter a note saying what to change." } });
    expect(await run(returnReviewRequest({}, requestForm(slug, token, "x".repeat(501)))))
      .toEqual({ fieldErrors: { note: "Use 500 characters or fewer for the note." } });

    const note = "Add a screenshot of step 2.\nThe secret phrase is swordfish.";
    expect(await run(returnReviewRequest({}, requestForm(slug, token, note))))
      .toEqual({ redirectedTo: `/admin/articles/${slug}?saved=returned` });
    const returned = (await request(slug))!;
    expect(returned).toMatchObject({ submittedBy: student.id, returnedBy: editor.id, note });
    expect(returned.token > token).toBe(true);
    const event = (await events(slug)).at(-1)!;
    expect(event).toMatchObject({
      action: "article.review_returned",
      actorRole: "editor",
      details: { submittedBy: "Sam Student", noteLength: note.length },
    });
    expect(JSON.stringify(event.details)).not.toContain("swordfish");

    // A stale or repeated return is refused.
    expect(await run(returnReviewRequest({}, requestForm(slug, returned.token, "Again"))))
      .toEqual({ error: "These changes were already returned. Reload the page." });

    // The returned request isn't awaiting review, and its note shows until the student resubmits.
    const listed = (await listAdminArticles()).find((article) => article.slug === slug);
    expect(listed?.reviewRequest?.returnedAt).toBeInstanceOf(Date);

    signIn(student);
    expect(await run(updateArticle({}, await editForm(slug, topicSlug, { body: JSON.stringify(paragraph("Fixed")) }))))
      .toEqual({ redirectedTo: `/admin/articles/${slug}?saved=working-draft` });
    expect((await request(slug))?.note).toBe(note);
    expect(await run(updateArticle({}, await editForm(slug, topicSlug, { intent: "submit-review", body: JSON.stringify(paragraph("Fixed")) }))))
      .toEqual({ redirectedTo: `/admin/articles/${slug}?saved=submitted` });
    const resubmitted = (await request(slug))!;
    expect(resubmitted).toMatchObject({ returnedBy: null, note: null });
    expect(resubmitted.token > returned.token).toBe(true);
    expect((await events(slug)).at(-1)).toMatchObject({ action: "article.review_requested", details: { resubmitted: true } });
  });

  it("keeps the returned version in Revision history when the student worker saves again", async () => {
    const student = await account("Sam Student", "student_worker");
    const { slug, topicSlug } = await liveArticleSubmittedBy(student, "Returned version");
    const editor = await account("Pat Editor", "editor");
    signIn(editor);
    expect(await run(returnReviewRequest({}, requestForm(slug, (await request(slug))!.token, "Add a screenshot."))))
      .toEqual({ redirectedTo: `/admin/articles/${slug}?saved=returned` });

    // Within the 10 minutes that would merge two of the student worker's saves.
    signIn(student);
    expect(await run(updateArticle({}, await editForm(slug, topicSlug, { body: JSON.stringify(paragraph("Student retry")) }))))
      .toEqual({ redirectedTo: `/admin/articles/${slug}?saved=working-draft` });
    expect((await revisions(slug)).map(({ bodyText }) => bodyText)).toEqual(["Live body", "Returned version", "Student retry"]);
  });
});

describe("discarding a working draft", () => {
  it("keeps the discarded draft in Revision history when the same editor starts a new one", async () => {
    const { slug, topicSlug } = await insertArticle({ published: true, bodyText: "Live body" });
    const editor = await account("Pat Editor", "editor");
    signIn(editor);
    expect(await run(updateArticle({}, await editForm(slug, topicSlug, { body: JSON.stringify(paragraph("Discarded draft text")) }))))
      .toEqual({ redirectedTo: `/admin/articles/${slug}?saved=working-draft` });
    const current = await tokens(slug);
    const form = new FormData();
    form.set("originalSlug", slug);
    form.set("updatedToken", current.updatedToken);
    form.set("draftToken", current.draftToken ?? "");
    expect(await run(discardWorkingDraft({}, form))).toEqual({ redirectedTo: `/admin/articles/${slug}?saved=discarded-draft` });

    // Within the 10 minutes that would merge two of the editor's saves.
    expect(await run(updateArticle({}, await editForm(slug, topicSlug, { body: JSON.stringify(paragraph("New draft text")) }))))
      .toEqual({ redirectedTo: `/admin/articles/${slug}?saved=working-draft` });
    const rows = await revisions(slug);
    expect(rows.map(({ bodyText }) => bodyText)).toEqual(["Live body", "Discarded draft text", "New draft text"]);
    // The new draft's later saves still merge into its own revision.
    expect(rows.at(-1)?.mergeable).toBe(true);
    expect(await run(updateArticle({}, await editForm(slug, topicSlug, { body: JSON.stringify(paragraph("New draft text, edited")) }))))
      .toEqual({ redirectedTo: `/admin/articles/${slug}?saved=working-draft` });
    expect((await revisions(slug)).map(({ bodyText }) => bodyText))
      .toEqual(["Live body", "Discarded draft text", "New draft text, edited"]);
  });
});

describe("approving", () => {
  it("publishes through the normal path, ending the request and naming the submitter in the log", async () => {
    const student = await account("Sam Student", "student_worker");
    const { slug, topicSlug } = await liveArticleSubmittedBy(student, "Reviewed changes");
    const editor = await account("Pat Editor", "editor");
    signIn(editor);

    expect(await run(updateArticle({}, await editForm(slug, topicSlug, {
      intent: "apply",
      body: JSON.stringify(paragraph("Reviewed changes, tidied")),
    })))).toEqual({ redirectedTo: `/admin/articles/${slug}?saved=published` });
    expect(await request(slug)).toBeNull();
    const [live] = await queryRows<{ bodyText: string }>('SELECT body_text AS "bodyText" FROM articles WHERE slug = $1', [slug]);
    expect(live.bodyText).toBe("Reviewed changes, tidied");
    expect((await events(slug)).at(-1)).toMatchObject({ action: "article.published", details: { submittedBy: "Sam Student" } });
  });

  it("ends a request when its working draft is discarded, which student workers can do only to their own", async () => {
    const student = await account("Sam Student", "student_worker");
    const { slug } = await liveArticleSubmittedBy(student);
    const discardForm = async () => {
      const current = await tokens(slug);
      const form = new FormData();
      form.set("originalSlug", slug);
      form.set("updatedToken", current.updatedToken);
      form.set("draftToken", current.draftToken ?? "");
      return form;
    };

    const other = await account("Alex Student", "student_worker");
    signIn(other);
    expect(await run(discardWorkingDraft({}, await discardForm()))).toEqual({
      error: studentDiscardForbidden,
    });
    expect(await request(slug)).not.toBeNull();

    signIn(student);
    expect(await run(discardWorkingDraft({}, await discardForm())))
      .toEqual({ redirectedTo: `/admin/articles/${slug}?saved=discarded-draft` });
    expect(await request(slug)).toBeNull();
  });

  it("doesn't let a student worker discard someone else's working draft by saving it or restoring into it", async () => {
    const { slug, topicSlug } = await insertArticle({ published: true, bodyText: "Live body" });
    const editor = await account("Pat Editor", "editor");
    signIn(editor);
    expect(await run(updateArticle({}, await editForm(slug, topicSlug, { body: JSON.stringify(paragraph("Editor's draft")) }))))
      .toEqual({ redirectedTo: `/admin/articles/${slug}?saved=working-draft` });
    const discardForm = async () => {
      const current = await tokens(slug);
      const form = new FormData();
      form.set("originalSlug", slug);
      form.set("updatedToken", current.updatedToken);
      form.set("draftToken", current.draftToken ?? "");
      return form;
    };
    const draftText = async () => (await queryRows<{ bodyText: string }>(
      'SELECT body_text AS "bodyText" FROM article_working_drafts WHERE article_slug = $1', [slug],
    ))[0]?.bodyText;

    // Saving the editor's draft makes the student worker its last editor, but not theirs to discard.
    const student = await account("Sam Student", "student_worker");
    signIn(student);
    expect(await run(updateArticle({}, await editForm(slug, topicSlug, { body: JSON.stringify(paragraph("Editor's draft!")) }))))
      .toEqual({ redirectedTo: `/admin/articles/${slug}?saved=working-draft` });
    expect((await listAdminArticles()).find((article) => article.slug === slug)?.workingDraftMine).toBe(false);
    expect(await run(discardWorkingDraft({}, await discardForm()))).toEqual({ error: studentDiscardForbidden });

    // Nor does restoring a revision into it.
    const [first] = await revisions(slug);
    const restore = await discardForm();
    restore.set("revisionId", first.id);
    expect(await run(restoreArticleRevision({}, restore))).toEqual({ redirectedTo: `/admin/articles/${slug}?saved=restored` });
    expect(await run(discardWorkingDraft({}, await discardForm()))).toEqual({ error: studentDiscardForbidden });
    expect(await draftText()).not.toBeUndefined();

    // A draft the student worker started stops being theirs alone once someone else saves it.
    signIn(editor);
    expect(await run(discardWorkingDraft({}, await discardForm())))
      .toEqual({ redirectedTo: `/admin/articles/${slug}?saved=discarded-draft` });
    signIn(student);
    expect(await run(updateArticle({}, await editForm(slug, topicSlug, { body: JSON.stringify(paragraph("Student's draft")) }))))
      .toEqual({ redirectedTo: `/admin/articles/${slug}?saved=working-draft` });
    expect((await listAdminArticles()).find((article) => article.slug === slug)?.workingDraftMine).toBe(true);
    signIn(editor);
    expect(await run(updateArticle({}, await editForm(slug, topicSlug, { body: JSON.stringify(paragraph("Student's draft, edited")) }))))
      .toEqual({ redirectedTo: `/admin/articles/${slug}?saved=working-draft` });
    signIn(student);
    expect(await run(updateArticle({}, await editForm(slug, topicSlug, { body: JSON.stringify(paragraph("Student's draft again")) }))))
      .toEqual({ redirectedTo: `/admin/articles/${slug}?saved=working-draft` });
    expect(await run(discardWorkingDraft({}, await discardForm()))).toEqual({ error: studentDiscardForbidden });
    expect(await draftText()).toBe("Student's draft again");
  });

  it("lets a student worker restore a revision into the working draft", async () => {
    const student = await account("Sam Student", "student_worker");
    const { slug } = await liveArticleSubmittedBy(student);
    const [first] = await revisions(slug);
    const current = await tokens(slug);
    const form = new FormData();
    form.set("originalSlug", slug);
    form.set("updatedToken", current.updatedToken);
    form.set("draftToken", current.draftToken ?? "");
    form.set("revisionId", first.id);
    expect(await run(restoreArticleRevision({}, form))).toEqual({ redirectedTo: `/admin/articles/${slug}?saved=restored` });
    const [live] = await queryRows<{ published: boolean }>("SELECT published FROM articles WHERE slug = $1", [slug]);
    expect(live.published).toBe(true);
  });
});

describe("review owners", () => {
  it("are editors and administrators: student workers aren't offered or accepted, except as the current owner", async () => {
    const student = await account("Sam Student", "student_worker");
    const editor = await account("Pat Editor", "editor");
    const admin = await account("Ada Admin", "admin");
    const { slug, topicSlug } = await insertArticle({ published: true });
    signIn(editor);

    const offered = (await listArticleOwners(slug)).map(({ id }) => id);
    expect(offered).toEqual(expect.arrayContaining([editor.id, admin.id]));
    expect(offered).not.toContain(student.id);

    const refused = { fieldErrors: { ownerId: "Choose an editorial account in your organization." } };
    const { reviewToken } = await tokens(slug);
    expect(await run(updateArticle({}, await editForm(slug, topicSlug, { ownerId: student.id, reviewToken }))))
      .toEqual(refused);
    const topic = await createTopic();
    const created = newArticleForm(topic, { intent: "working-draft", ownerId: student.id });
    expect(await run(createArticle({}, created.form))).toEqual(refused);
    expect(await queryRows("SELECT slug FROM articles WHERE slug = $1", [created.slug])).toEqual([]);
    const [before] = await queryRows<{ ownerId: string | null }>('SELECT owner_id::text AS "ownerId" FROM articles WHERE slug = $1', [slug]);
    expect(before.ownerId).toBeNull();

    // An owner whose role changed later is still listed, and saving them again is accepted.
    expect(await run(updateArticle({}, await editForm(slug, topicSlug, { ownerId: editor.id, reviewToken }))))
      .toEqual({ redirectedTo: `/admin/articles/${slug}?saved=1` });
    await queryRows("UPDATE admin_accounts SET role = 'student_worker' WHERE id = $1", [editor.id]);
    signIn(admin);
    expect((await listArticleOwners(slug)).map(({ id }) => id)).toContain(editor.id);
    expect((await listArticleOwners()).map(({ id }) => id)).not.toContain(editor.id);
    expect(await run(updateArticle({}, await editForm(slug, topicSlug, { ownerId: editor.id, reviewToken: (await tokens(slug)).reviewToken }))))
      .toEqual({ redirectedTo: `/admin/articles/${slug}?saved=1` });

    // Student workers get only the current owner's name, not every account.
    signIn(student);
    expect(await listArticleOwners(slug)).toEqual([{ id: editor.id, name: "Pat Editor" }]);
    expect(await listArticleOwners()).toEqual([]);
  });

  it("show when an article was last reviewed to every role, and by whom only to administrators", async () => {
    const student = await account("Sam Student", "student_worker");
    const editor = await account("Pat Editor", "editor");
    const admin = await account("Ada Admin", "admin");
    const { slug } = await insertArticle({ published: true });
    await queryRows("UPDATE articles SET owner_id = $2 WHERE slug = $1", [slug, editor.id]);
    signIn(editor);

    const listed = async () => (await listAdminArticles()).find((article) => article.slug === slug)!;
    expect(await listed()).toMatchObject({ lastReviewedAt: null, lastReviewerName: null, ownerId: editor.id, ownerName: "Pat Editor" });

    const { updatedToken, reviewToken } = await tokens(slug);
    const review = new FormData();
    review.set("slug", slug);
    review.set("updatedToken", updatedToken);
    review.set("reviewToken", reviewToken);
    review.set("reviewDueOn", "2027-06-01");
    expect(await run(markArticleReviewed({}, review))).toEqual({ redirectedTo: "/admin?reviewed=1" });

    const reviewed = await listed();
    expect(reviewed.lastReviewedAt).toBeInstanceOf(Date);
    expect(reviewed.lastReviewerName).toBeNull();
    signIn(student);
    expect(await listed()).toMatchObject({ lastReviewedAt: reviewed.lastReviewedAt, lastReviewerName: null, ownerName: "Pat Editor" });
    signIn(admin);
    expect(await listed()).toMatchObject({ lastReviewedAt: reviewed.lastReviewedAt, lastReviewerName: "Pat Editor" });
  });
});

describe("what student workers can't do", () => {
  async function studentWithArticle(published = true) {
    const student = await account("Sam Student", "student_worker");
    signIn(student);
    return { student, ...await insertArticle({ published }) };
  }

  it("refuses publishing a new article and setting its review schedule", async () => {
    await studentWithArticle();
    const topic = await createTopic();
    const publish = newArticleForm(topic, { intent: "apply" });
    expect(await run(createArticle({}, publish.form))).toEqual({ error: expect.stringMatching(/^Student workers can’t publish/) });
    const published = newArticleForm(topic, { intent: "working-draft", published: "true" });
    published.form.delete("intent");
    expect(await run(createArticle({}, published.form))).toEqual({ error: expect.stringMatching(/^Student workers can’t publish/) });
    const owned = newArticleForm(topic, { intent: "working-draft", reviewDueOn: "2027-06-01" });
    expect(await run(createArticle({}, owned.form)))
      .toEqual({ error: "Only editors and administrators can change the review owner or due date." });
    const slugs = [publish.slug, published.slug, owned.slug];
    expect(await queryRows("SELECT slug FROM articles WHERE slug = ANY($1::text[])", [slugs])).toEqual([]);
  });

  it("refuses publishing changes, changing the review schedule, unpublishing and marking reviewed", async () => {
    const { slug, topicSlug } = await studentWithArticle();
    const before = await tokens(slug);

    expect(await run(updateArticle({}, await editForm(slug, topicSlug, { intent: "apply" }))))
      .toEqual({ error: expect.stringMatching(/^Student workers can’t publish/) });
    expect(await run(updateArticle({}, await editForm(slug, topicSlug, { reviewDueOn: "2027-06-01", reviewToken: before.reviewToken }))))
      .toEqual({ error: "Only editors and administrators can change the review owner or due date." });

    const version = new FormData();
    version.set("originalSlug", slug);
    version.set("updatedToken", before.updatedToken);
    version.set("draftToken", "");
    expect(await run(unpublishArticle({}, version))).toEqual({ error: "Only editors and administrators can unpublish articles." });

    const review = new FormData();
    review.set("slug", slug);
    review.set("updatedToken", before.updatedToken);
    review.set("reviewToken", before.reviewToken);
    review.set("reviewDueOn", "2027-06-01");
    expect(await run(markArticleReviewed({}, review))).toEqual({ error: "Only editors and administrators can mark articles reviewed." });

    expect(await tokens(slug)).toEqual(before);
    const [article] = await queryRows<{ published: boolean; dueOn: string | null }>(
      'SELECT published, review_due_on::text AS "dueOn" FROM articles WHERE slug = $1', [slug],
    );
    expect(article).toEqual({ published: true, dueOn: null });
  });

  it("refuses changing topics", async () => {
    await studentWithArticle();
    const form = new FormData();
    const slug = uniqueSlug("topic");
    form.set("slug", slug);
    form.set("title", "Student topic");
    form.set("description", "");
    form.set("sortOrder", "0");
    expect(await run(createTopicAction({}, form))).toEqual({ error: "Only editors and administrators can change topics." });
    expect(await queryRows("SELECT slug FROM topics WHERE slug = $1", [slug])).toEqual([]);
  });
});
