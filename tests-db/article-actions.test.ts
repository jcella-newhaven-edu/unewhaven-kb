// The article server actions, run against PostgreSQL with the session and Next.js cache calls stubbed.
import { randomUUID } from "node:crypto";
import type { JSONContent } from "@tiptap/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createArticle,
  discardWorkingDraft,
  duplicateArticle,
  restoreArticleRevision,
  trashArticle,
  unpublishArticle,
  updateArticle,
} from "@/lib/admin/article-actions";
import { readAdminSession, type AdminSession } from "@/lib/admin/auth";
import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { queryRows } from "@/lib/postgres";
import { createArticle as insertArticle, createEditor, createTopic, paragraph, revisions, uniqueSlug } from "./fixtures";

vi.mock("@/lib/admin/auth", () => ({ readAdminSession: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

const missingImage = { fieldErrors: { body: "An uploaded image is no longer available. Remove it and upload it again." } };

async function signInAs(role: "admin" | "editor" = "editor") {
  const id = await createEditor("Action Editor", role);
  const session: AdminSession = { id, displayName: "Action Editor", email: null, role };
  vi.mocked(readAdminSession).mockResolvedValue(session);
  return id;
}

/** An account in the signed-in editor's organization. */
async function colleagueOf(editorId: string) {
  const [account] = await queryRows<{ id: string }>(
    `INSERT INTO admin_accounts (tenant_id, object_id, display_name, role)
     SELECT tenant_id, gen_random_uuid(), 'New Owner', 'editor' FROM admin_accounts WHERE id = $1
     RETURNING id::text`,
    [editorId],
  );
  return account.id;
}

async function storeImage() {
  const [image] = await queryRows<{ id: string }>(
    "INSERT INTO article_images (content_type, content) VALUES ('image/png', '\\x89504e47'::bytea) RETURNING id::text",
  );
  return image.id;
}

function withImage(text: string, id: string): JSONContent {
  return {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text }] },
      { type: "image", attrs: { src: `/api/article-images/${id}`, alt: "Screenshot" } },
      { type: "paragraph" },
    ],
  };
}

type ArticleState = {
  updatedToken: string;
  reviewToken: string;
  ownerId: string | null;
  reviewDueOn: string | null;
  bodyText: string;
  published: boolean;
};

async function articleState(slug: string) {
  const [article] = await queryRows<ArticleState>(
    `SELECT to_char(updated AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "updatedToken",
            review_version::text AS "reviewToken", owner_id::text AS "ownerId",
            to_char(review_due_on, 'YYYY-MM-DD') AS "reviewDueOn", body_text AS "bodyText", published
     FROM articles WHERE slug = $1`,
    [slug],
  );
  return article;
}

async function workingDraft(slug: string) {
  const [draft] = await queryRows<{ bodyText: string; updatedToken: string }>(
    `SELECT body_text AS "bodyText", to_char(updated AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "updatedToken"
     FROM article_working_drafts WHERE article_slug = $1`,
    [slug],
  );
  return draft ?? null;
}

/** The editor's form for an existing article: unchanged fields, plus whatever the test sets. */
async function editForm(slug: string, topicSlug: string, fields: Record<string, string> = {}) {
  const article = await articleState(slug);
  const [current] = await queryRows<{ title: string }>("SELECT title FROM articles WHERE slug = $1", [slug]);
  const form = new FormData();
  const values: Record<string, string> = {
    originalSlug: slug,
    updatedToken: article.updatedToken,
    draftToken: (await workingDraft(slug))?.updatedToken ?? "",
    slug,
    title: current.title,
    summary: "",
    topicSlug,
    intent: "working-draft",
    ...fields,
  };
  for (const [name, value] of Object.entries(values)) form.set(name, value);
  return form;
}

beforeEach(() => {
  vi.mocked(readAdminSession).mockReset();
  vi.mocked(redirect).mockReset();
});

/** A successful save ends by redirecting to the editor with a notice; a failure returns its state. */
async function save(result: Promise<unknown>) {
  const state = await result;
  return state ?? { redirectedTo: vi.mocked(redirect).mock.lastCall?.[0] };
}

describe("createArticle", () => {
  function newArticleForm(topicSlug: string, body: JSONContent) {
    const form = new FormData();
    form.set("slug", uniqueSlug("created"));
    form.set("title", "Created");
    form.set("summary", "");
    form.set("topicSlug", topicSlug);
    form.set("published", "false");
    form.set("body", JSON.stringify(body));
    return form;
  }

  it("saves an article that uses an uploaded image", async () => {
    await signInAs();
    const topicSlug = await createTopic();
    const form = newArticleForm(topicSlug, withImage("Steps", await storeImage()));
    const result = await save(createArticle({}, form));
    expect(result).toMatchObject({ redirectedTo: expect.stringContaining("?saved=1") });
    expect(await articleState(form.get("slug") as string)).toMatchObject({ published: false });
  });

  it("refuses an image that was deleted, for example by cleanup while the editor was open", async () => {
    await signInAs();
    const topicSlug = await createTopic();
    const form = newArticleForm(topicSlug, withImage("Steps", randomUUID()));
    expect(await save(createArticle({}, form))).toEqual(missingImage);
    expect(await articleState(form.get("slug") as string)).toBeUndefined();
  });
});

describe("updateArticle", () => {
  it("changes only the review settings of a live article when its content is unchanged", async () => {
    const owner = await colleagueOf(await signInAs());
    const { slug, topicSlug } = await insertArticle({ published: true, bodyText: "Live body" });
    const before = await articleState(slug);

    const result = await save(updateArticle({}, await editForm(slug, topicSlug, {
      ownerId: owner,
      reviewDueOn: "2027-06-30",
      reviewToken: before.reviewToken,
    })));

    expect(result).toEqual({ redirectedTo: `/admin/articles/${slug}?saved=1` });
    expect(await workingDraft(slug)).toBeNull();
    expect(await revisions(slug)).toEqual([]);
    expect(await articleState(slug)).toMatchObject({
      ownerId: owner, reviewDueOn: "2027-06-30", bodyText: "Live body", updatedToken: before.updatedToken,
    });
  });

  it("records no review change when the form sends the current owner's ID in upper case", async () => {
    const owner = await colleagueOf(await signInAs());
    const { slug, topicSlug } = await insertArticle({ published: true, bodyText: "Live body" });
    await queryRows("UPDATE articles SET owner_id = $2 WHERE slug = $1", [slug, owner]);
    const before = await articleState(slug);

    expect(await save(updateArticle({}, await editForm(slug, topicSlug, {
      intent: "apply",
      published: "true",
      ownerId: owner.toUpperCase(),
      reviewToken: before.reviewToken,
      body: JSON.stringify(paragraph("Live body, edited")),
    })))).toEqual({ redirectedTo: `/admin/articles/${slug}?saved=published` });

    const actions = await queryRows<{ action: string }>(
      "SELECT action FROM audit_events WHERE entity_type = 'article' AND entity_id = $1 ORDER BY id", [slug],
    );
    expect(actions.map(({ action }) => action)).toEqual(["article.published"]);
    expect(await articleState(slug)).toMatchObject({ ownerId: owner, reviewToken: before.reviewToken });
  });

  it("changes only the review settings of an unpublished article when its content is unchanged", async () => {
    const owner = await colleagueOf(await signInAs());
    const { slug, topicSlug } = await insertArticle({ published: false, bodyText: "Draft body" });
    const before = await articleState(slug);

    const result = await save(updateArticle({}, await editForm(slug, topicSlug, {
      ownerId: owner,
      reviewDueOn: "2027-06-30",
      reviewToken: before.reviewToken,
    })));

    expect(result).toEqual({ redirectedTo: `/admin/articles/${slug}?saved=1` });
    expect(await revisions(slug)).toEqual([]);
    expect(await articleState(slug)).toMatchObject({
      ownerId: owner, reviewDueOn: "2027-06-30", bodyText: "Draft body", published: false, updatedToken: before.updatedToken,
    });
    const [{ lastEditorId }] = await queryRows<{ lastEditorId: string | null }>(
      `SELECT last_editor_id::text AS "lastEditorId" FROM articles WHERE slug = $1`,
      [slug],
    );
    expect(lastEditorId).toBeNull();
    const events = await queryRows<{ action: string }>(
      "SELECT action FROM audit_events WHERE entity_id = $1 ORDER BY id",
      [slug],
    );
    expect(events.map(({ action }) => action)).toEqual(["article.review_settings_changed"]);
  });

  it("still merges the working draft of an unpublished article when only the review settings change", async () => {
    await signInAs();
    const { slug, topicSlug } = await insertArticle({ published: true, bodyText: "Live body" });
    await save(updateArticle({}, await editForm(slug, topicSlug, { body: JSON.stringify(paragraph("Draft body")) })));
    // Unpublish keeps the working draft.
    await queryRows("UPDATE articles SET published = false WHERE slug = $1", [slug]);
    expect(await workingDraft(slug)).toMatchObject({ bodyText: "Draft body" });

    const result = await save(updateArticle({}, await editForm(slug, topicSlug, {
      reviewDueOn: "2027-01-15",
      reviewToken: (await articleState(slug)).reviewToken,
    })));

    expect(result).toEqual({ redirectedTo: `/admin/articles/${slug}?saved=1` });
    expect(await workingDraft(slug)).toBeNull();
    expect(await articleState(slug)).toMatchObject({ reviewDueOn: "2027-01-15", bodyText: "Draft body", published: false });
  });

  it("treats a resubmitted body with reordered keys as unchanged", async () => {
    const owner = await colleagueOf(await signInAs());
    const { slug, topicSlug } = await insertArticle({ published: true, bodyText: "Live body" });
    const before = await articleState(slug);
    // jsonb returns keys in its own order; the editor sends them in another.
    const body = { content: [{ content: [{ text: "Live body", type: "text" }], type: "paragraph" }], type: "doc" };

    await save(updateArticle({}, await editForm(slug, topicSlug, {
      body: JSON.stringify(body),
      ownerId: owner,
      reviewToken: before.reviewToken,
    })));

    expect(await workingDraft(slug)).toBeNull();
    expect(await articleState(slug)).toMatchObject({ ownerId: owner });
  });

  it("leaves an existing working draft alone when only the review settings change", async () => {
    await signInAs();
    const { slug, topicSlug } = await insertArticle({ published: true, bodyText: "Live body" });
    await save(updateArticle({}, await editForm(slug, topicSlug, { body: JSON.stringify(paragraph("Draft body")) })));
    const draft = await workingDraft(slug);
    expect(draft).toMatchObject({ bodyText: "Draft body" });
    const history = await revisions(slug);

    const result = await save(updateArticle({}, await editForm(slug, topicSlug, {
      reviewDueOn: "2027-01-15",
      reviewToken: (await articleState(slug)).reviewToken,
    })));

    expect(result).toEqual({ redirectedTo: `/admin/articles/${slug}?saved=1` });
    expect(await workingDraft(slug)).toEqual(draft);
    expect(await revisions(slug)).toEqual(history);
    expect(await articleState(slug)).toMatchObject({ reviewDueOn: "2027-01-15", bodyText: "Live body" });
  });

  it("still saves a working draft when the content changes", async () => {
    await signInAs();
    const { slug, topicSlug } = await insertArticle({ published: true, bodyText: "Live body" });

    const result = await save(updateArticle({}, await editForm(slug, topicSlug, { title: "Retitled" })));

    expect(result).toEqual({ redirectedTo: `/admin/articles/${slug}?saved=working-draft` });
    expect(await workingDraft(slug)).toMatchObject({ bodyText: "Live body" });
    expect((await revisions(slug)).map(({ kind, title }) => [kind, title])).toEqual([
      ["baseline", `Title ${slug}`],
      ["draft", "Retitled"],
    ]);
  });

  it("points a stale review change at the review fields, so the editor can undo it and keep its edits", async () => {
    await signInAs();
    const { slug, topicSlug } = await insertArticle({ published: true, bodyText: "Live body" });
    const before = await articleState(slug);
    // Someone else marks the article reviewed while this editor is open.
    await queryRows("UPDATE articles SET review_due_on = DATE '2027-03-01' WHERE slug = $1", [slug]);
    expect((await articleState(slug)).reviewToken).not.toBe(before.reviewToken);

    const result = await save(updateArticle({}, await editForm(slug, topicSlug, {
      title: "Retitled",
      reviewDueOn: "2027-06-30",
      reviewToken: before.reviewToken,
    })));

    expect(result).toEqual({
      error: "Someone else changed the review owner or due date while you were editing. Your edits are still here.",
      fieldErrors: { reviewToken: expect.stringMatching(/^Undo your review changes/) },
    });
    expect(result).not.toHaveProperty("error", expect.stringContaining("Reload"));
    expect(await workingDraft(slug)).toBeNull();

    // Without the review fields, as after Undo, the same edits save.
    const retry = await save(updateArticle({}, await editForm(slug, topicSlug, { title: "Retitled" })));
    expect(retry).toEqual({ redirectedTo: `/admin/articles/${slug}?saved=working-draft` });
    expect(await articleState(slug)).toMatchObject({ reviewDueOn: "2027-03-01" });
  });

  it.each(["working-draft", "apply"])("refuses a body with a deleted image (%s)", async (intent) => {
    await signInAs();
    const { slug, topicSlug } = await insertArticle({ published: true, bodyText: "Live body" });
    const before = await articleState(slug);

    const result = await save(updateArticle({}, await editForm(slug, topicSlug, {
      intent,
      published: "true",
      body: JSON.stringify(withImage("New steps", randomUUID())),
    })));

    expect(result).toMatchObject(missingImage);
    expect(await workingDraft(slug)).toBeNull();
    expect(await revisions(slug)).toEqual([]);
    expect(await articleState(slug)).toEqual(before);
  });

  it("publishes a body whose uploaded image exists", async () => {
    await signInAs();
    const { slug, topicSlug } = await insertArticle({ published: true, bodyText: "Live body" });
    const result = await save(updateArticle({}, await editForm(slug, topicSlug, {
      intent: "apply",
      published: "true",
      body: JSON.stringify(withImage("New steps", await storeImage())),
    })));
    expect(result).toEqual({ redirectedTo: `/admin/articles/${slug}?saved=published` });
    expect(await articleState(slug)).toMatchObject({ bodyText: expect.stringContaining("New steps") });
  });
});

describe("restoreArticleRevision", () => {
  it("refuses a revision whose uploaded image is gone", async () => {
    const editor = await signInAs();
    const { slug, topicSlug } = await insertArticle({ published: false, bodyText: "Current" });
    const [revision] = await queryRows<{ id: string }>(
      `INSERT INTO article_revisions
         (article_slug, slug, title, summary, topic_slug, topic_slugs, body, body_text, published, kind, editor_id)
       VALUES ($1, $1, 'Old', '', $2, ARRAY[$2], $3::jsonb, 'Old', false, 'draft', $4) RETURNING id::text`,
      [slug, topicSlug, JSON.stringify(withImage("Old", randomUUID())), editor],
    );
    const before = await articleState(slug);
    const form = new FormData();
    form.set("originalSlug", slug);
    form.set("updatedToken", before.updatedToken);
    form.set("draftToken", "");
    form.set("revisionId", revision.id);

    expect(await restoreArticleRevision({}, form)).toEqual({
      error: "This revision uses an uploaded image that is no longer available.",
    });
    expect(await articleState(slug)).toEqual(before);
  });
});

describe("the version check every change to an existing article makes", () => {
  const staleArticle = { error: "This article changed or was removed. Reload the page before trying again." };
  const oldToken = "2000-01-01T00:00:00.000000Z";

  it("refuses an out-of-date article or working draft token and changes nothing", async () => {
    await signInAs("admin");
    const { slug, topicSlug } = await insertArticle({ published: true, bodyText: "Live body" });
    expect(await save(updateArticle({}, await editForm(slug, topicSlug, { body: JSON.stringify(paragraph("Draft body")) }))))
      .toEqual({ redirectedTo: `/admin/articles/${slug}?saved=working-draft` });
    const [revision] = await revisions(slug);
    const article = await articleState(slug);
    const draft = (await workingDraft(slug))!;
    const actions = (tokens: { updatedToken: string; draftToken: string }) => {
      const form = (fields: Record<string, string>) => {
        const data = new FormData();
        for (const [name, value] of Object.entries(fields)) data.set(name, value);
        return data;
      };
      const edit = { originalSlug: slug, ...tokens };
      const bySlug = { slug, ...tokens };
      return [
        ["save", () => updateArticle({}, form({
          ...edit, slug, title: `Title ${slug}`, summary: "", topicSlug, intent: "working-draft",
          body: JSON.stringify(paragraph("Changed")),
        }))],
        ["unpublish", () => unpublishArticle({}, form(edit))],
        ["discard", () => discardWorkingDraft({}, form(edit))],
        ["restore", () => restoreArticleRevision({}, form({ ...edit, revisionId: revision.id }))],
        ["duplicate", () => duplicateArticle({}, form(bySlug))],
        ["trash", () => trashArticle({}, form(bySlug))],
      ] as const;
    };

    for (const tokens of [
      { updatedToken: oldToken, draftToken: draft.updatedToken },
      { updatedToken: article.updatedToken, draftToken: oldToken },
    ]) {
      for (const [name, action] of actions(tokens)) {
        expect(await save(action()), `${name} ${JSON.stringify(tokens)}`).toEqual(staleArticle);
      }
    }
    // A form from before the working draft was saved names no draft.
    for (const [name, action] of actions({ updatedToken: article.updatedToken, draftToken: "" })) {
      if (name === "discard") continue;
      expect(await save(action()), `${name} without a draft token`).toEqual(staleArticle);
    }
    expect(await articleState(slug)).toEqual(article);
    expect(await workingDraft(slug)).toEqual(draft);
    expect(await revisions(slug)).toHaveLength(2);
  });
});

describe("refreshing the public pages", () => {
  beforeEach(() => {
    vi.mocked(updateTag).mockClear();
    vi.mocked(revalidatePath).mockClear();
  });

  it("refreshes every cached article and topic query only when readers would see the change", async () => {
    await signInAs("admin");
    const { slug, topicSlug } = await insertArticle({ published: true, bodyText: "Live body" });

    // A working draft isn't public.
    expect(await save(updateArticle({}, await editForm(slug, topicSlug, { body: JSON.stringify(paragraph("Draft")) }))))
      .toEqual({ redirectedTo: `/admin/articles/${slug}?saved=working-draft` });
    expect(updateTag).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalledWith(`/articles/${slug}`);

    expect(await save(updateArticle({}, await editForm(slug, topicSlug, {
      intent: "apply", published: "true", body: JSON.stringify(paragraph("Published")),
    })))).toEqual({ redirectedTo: `/admin/articles/${slug}?saved=published` });
    expect(vi.mocked(updateTag).mock.calls).toEqual([["articles"], ["topics"]]);
    expect(revalidatePath).toHaveBeenCalledWith(`/articles/${slug}`);
    expect(revalidatePath).toHaveBeenCalledWith("/topics/[topic]", "page");

    vi.mocked(updateTag).mockClear();
    const form = new FormData();
    const state = await articleState(slug);
    form.set("slug", slug);
    form.set("updatedToken", state.updatedToken);
    form.set("draftToken", "");
    await trashArticle({}, form);
    expect(redirect).toHaveBeenLastCalledWith("/admin?trashed=1");
    expect(vi.mocked(updateTag).mock.calls).toEqual([["articles"], ["topics"]]);
  });
});
