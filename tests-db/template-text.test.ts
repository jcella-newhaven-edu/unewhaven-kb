// Publishing and submitting for review are refused while a new-article template's placeholder
// text is left in the body; saving a draft is not. Run against PostgreSQL with the session and
// Next.js cache calls stubbed. The check itself is tested in tests/template-text.test.ts.
import type { JSONContent } from "@tiptap/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { redirect } from "next/navigation";
import { createArticle, updateArticle } from "@/lib/admin/article-actions";
import { articleTemplate } from "@/lib/admin/article-templates";
import { readAdminSession } from "@/lib/admin/auth";
import { queryRows } from "@/lib/postgres";
import { runRecorded as save, signInAs } from "./actions";
import { createArticle as insertArticle, createTopic, editForm, formOf, paragraph, uniqueSlug } from "./fixtures";

vi.mock("@/lib/admin/auth", () => ({ readAdminSession: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

const steps: JSONContent = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Steps" }] },
    { type: "orderedList", content: ["Step one.", "Open GlobalProtect."].map((text) => ({
      type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text }] }],
    })) },
  ],
};
const refusal = (action: "publishing" | "submitting for review") => {
  const message = `Replace the template text before ${action}: “Step one.” under “Steps”.`;
  return { error: message, fieldErrors: { body: message } };
};

beforeEach(() => {
  vi.mocked(readAdminSession).mockReset();
  vi.mocked(redirect).mockReset();
});

async function article(slug: string) {
  const [row] = await queryRows<{ published: boolean; bodyText: string; draftText: string | null; requested: boolean }>(
    `SELECT a.published, a.body_text AS "bodyText", d.body_text AS "draftText",
            EXISTS (SELECT 1 FROM article_review_requests r WHERE r.article_slug = a.slug) AS requested
     FROM articles a LEFT JOIN article_working_drafts d ON d.article_slug = a.slug WHERE a.slug = $1`,
    [slug],
  );
  return row;
}

function newForm(topicSlug: string, body: JSONContent, fields: Record<string, string>) {
  const slug = uniqueSlug("templated");
  return { form: formOf({ slug, title: "Templated", summary: "", topicSlug, body: JSON.stringify(body), ...fields }), slug };
}

describe("template text", () => {
  it("refuses to publish a new article that still has it, and saves it as a draft", async () => {
    await signInAs("editor");
    const topicSlug = await createTopic();
    const published = newForm(topicSlug, steps, { intent: "apply", published: "true" });
    expect(await save(createArticle({}, published.form))).toEqual(refusal("publishing"));
    expect(await article(published.slug)).toBeUndefined();

    const draft = newForm(topicSlug, articleTemplate("how-to").body, { intent: "working-draft", published: "false" });
    expect(await save(createArticle({}, draft.form))).toEqual({ redirectedTo: `/admin/articles/${draft.slug}?saved=1` });
    expect(await article(draft.slug)).toMatchObject({ published: false });
  });

  it("refuses a student worker's submission of a new article that still has it", async () => {
    await signInAs("student_worker");
    const topicSlug = await createTopic();
    const { form, slug } = newForm(topicSlug, steps, { intent: "submit-review" });
    expect(await save(createArticle({}, form))).toEqual(refusal("submitting for review"));
    expect(await article(slug)).toBeUndefined();
  });

  it("refuses to publish a saved draft that still has it, even when the form leaves the body out", async () => {
    await signInAs("editor");
    const { slug, topicSlug } = await insertArticle({ published: false, body: steps, bodyText: "Steps\nStep one." });

    expect(await save(updateArticle({}, await editForm(slug, topicSlug, { intent: "apply", published: "true" }))))
      .toEqual(refusal("publishing"));
    expect(await article(slug)).toMatchObject({ published: false });

    // Once the text is replaced, it publishes.
    const fixed = JSON.stringify(paragraph("Open GlobalProtect and sign in."));
    expect(await save(updateArticle({}, await editForm(slug, topicSlug, { intent: "apply", published: "true", body: fixed }))))
      .toEqual({ redirectedTo: `/admin/articles/${slug}?saved=published` });
    expect(await article(slug)).toMatchObject({ published: true, bodyText: "Open GlobalProtect and sign in." });
  });

  it("saves a live article's working draft with it, then refuses to publish that draft", async () => {
    await signInAs("admin");
    const { slug, topicSlug } = await insertArticle({ published: true, bodyText: "Live body" });

    expect(await save(updateArticle({}, await editForm(slug, topicSlug, { intent: "working-draft", body: JSON.stringify(steps) }))))
      .toEqual({ redirectedTo: `/admin/articles/${slug}?saved=working-draft` });
    expect(await save(updateArticle({}, await editForm(slug, topicSlug, { intent: "apply", published: "true" }))))
      .toEqual(refusal("publishing"));
    expect(await article(slug)).toMatchObject({ published: true, bodyText: "Live body", draftText: expect.stringContaining("Step one.") });
  });

  it("refuses a student worker's submission of a saved draft that still has it, then accepts it once replaced", async () => {
    await signInAs("student_worker");
    const { slug, topicSlug } = await insertArticle({ published: false, body: steps, bodyText: "Steps\nStep one." });

    expect(await save(updateArticle({}, await editForm(slug, topicSlug, { intent: "submit-review" }))))
      .toEqual(refusal("submitting for review"));
    expect(await article(slug)).toMatchObject({ requested: false });

    const fixed = JSON.stringify(paragraph("Open GlobalProtect and sign in."));
    expect(await save(updateArticle({}, await editForm(slug, topicSlug, { intent: "submit-review", body: fixed }))))
      .toEqual({ redirectedTo: `/admin/articles/${slug}?saved=submitted` });
    expect(await article(slug)).toMatchObject({ requested: true, published: false });
  });

  it("doesn't mistake the same words inside real prose for it", async () => {
    await signInAs("editor");
    const topicSlug = await createTopic();
    const { form, slug } = newForm(topicSlug, paragraph("Step one. Open GlobalProtect."), { intent: "apply", published: "true" });
    expect(await save(createArticle({}, form))).toEqual({ redirectedTo: `/admin/articles/${slug}?saved=published` });
  });
});
