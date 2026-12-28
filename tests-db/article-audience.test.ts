// Article audience labels against PostgreSQL, with the session and Next.js cache calls stubbed:
// working drafts, revisions, the audit trail, Submit for review, Duplicate, content export and
// import, the public data the lists read and the Audience filter on search.
import { randomBytes, randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createArticle, duplicateArticle, restoreArticleRevision, updateArticle } from "@/lib/admin/article-actions";
import { getAdminArticle, listAdminArticles, listArticleRevisions } from "@/lib/admin/articles";
import { getAdminSession, readAdminSession, type AdminSession } from "@/lib/admin/auth";
import { exportContentTransfer } from "@/lib/admin/content-transfer-export";
import { parseContentTransfer } from "@/lib/admin/content-transfer-format";
import { planContentTransfer } from "@/lib/admin/content-transfer-import";
import type { AdminRole } from "@/lib/admin/roles";
import { describeAuditEvent, type AuditDetails } from "@/lib/audit-events";
import { getAllArticles, getArticle, getRelatedGuides } from "@/lib/data/articles";
import { getGettingStartedPage } from "@/lib/data/getting-started";
import { searchArticles } from "@/lib/data/search";
import { queryRows } from "@/lib/postgres";
import { createArticle as insertArticle, createTopic, paragraph, uniqueSlug } from "./fixtures";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn(), updateTag: vi.fn(), revalidatePath: vi.fn() }));
vi.mock("@/lib/admin/auth", () => ({ getAdminSession: vi.fn(), readAdminSession: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((location: string) => {
    throw new Error(`redirect ${location}`);
  }),
  unstable_rethrow: vi.fn(),
}));

const tenant = randomUUID();
const versionFormat = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;

async function signInAs(role: AdminRole, name = `Audience ${role}`): Promise<AdminSession> {
  const [row] = await queryRows<{ id: string }>(
    `INSERT INTO admin_accounts (tenant_id, object_id, display_name, role)
     VALUES ($1, gen_random_uuid(), $2, $3) RETURNING id::text`,
    [tenant, name, role],
  );
  const session: AdminSession = { id: row.id, displayName: name, email: null, role };
  vi.mocked(readAdminSession).mockResolvedValue(session);
  vi.mocked(getAdminSession).mockResolvedValue(session);
  return session;
}

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

/** Runs a server action, which ends by redirecting on success. */
async function redirected(result: Promise<unknown>) {
  await expect(result).rejects.toThrow(/^redirect /);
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

/** The editor's form for an existing article, as last loaded, plus whatever the test sets. */
async function editForm(slug: string, topicSlug: string, fields: Record<string, string>) {
  const { updatedToken, draftToken } = await tokens(slug);
  const [current] = await queryRows<{ title: string }>("SELECT title FROM articles WHERE slug = $1", [slug]);
  return form({
    originalSlug: slug, updatedToken, draftToken: draftToken ?? "", slug, title: current.title, summary: "",
    topicSlug, intent: "working-draft", ...fields,
  });
}

async function audienceOf(table: "articles" | "article_working_drafts", slug: string) {
  const column = table === "articles" ? "slug" : "article_slug";
  const [row] = await queryRows<{ audience: string }>(`SELECT audience FROM ${table} WHERE ${column} = $1`, [slug]);
  return row?.audience ?? null;
}

async function latestEvent(slug: string, action: string) {
  const [event] = await queryRows<{ action: string; details: AuditDetails; entityLabel: string }>(
    `SELECT action, details, entity_label AS "entityLabel" FROM audit_events
     WHERE entity_type = 'article' AND entity_id = $1 AND action = $2 ORDER BY id DESC LIMIT 1`,
    [slug, action],
  );
  return event;
}

/** A made-up word no other test's article uses, in letters only so the English stemmer leaves it alone. */
function word() {
  return `zq${[...randomBytes(8)].map((byte) => String.fromCharCode(97 + (byte % 26))).join("")}`;
}

beforeEach(() => {
  vi.mocked(readAdminSession).mockReset();
  vi.mocked(getAdminSession).mockReset();
});

describe("article audiences", () => {
  it("default to everyone, and go through the working draft, revisions, the audit trail and publishing", async () => {
    await signInAs("editor");
    const topicSlug = await createTopic();
    const plain = uniqueSlug("for-everyone");
    await redirected(createArticle({}, form({
      slug: plain, title: "For everyone", summary: "", topicSlug, published: "true", intent: "apply",
      body: JSON.stringify(paragraph("Steps.")),
    })));
    // A form without the field, such as an older page, makes an article for everyone.
    expect(await audienceOf("articles", plain)).toBe("everyone");

    const slug = uniqueSlug("for-students");
    await redirected(createArticle({}, form({
      slug, title: "Student guide", summary: "", topicSlug, published: "true", intent: "apply", audience: "students",
      body: JSON.stringify(paragraph("Steps.")),
    })));
    expect(await audienceOf("articles", slug)).toBe("students");
    const created = await latestEvent(slug, "article.created");
    expect(created.details).toMatchObject({ audience: "students" });
    expect(describeAuditEvent({ ...created, entityId: slug, repeatCount: 1 }).detail).toBe("Audience: Students.");

    // A working draft of the live article keeps the new audience private until it's published.
    await redirected(updateArticle({}, await editForm(slug, topicSlug, { audience: "faculty_staff" })));
    expect(await audienceOf("article_working_drafts", slug)).toBe("faculty_staff");
    expect(await audienceOf("articles", slug)).toBe("students");
    expect((await getArticle(slug))?.audience).toBe("students");
    const saved = await latestEvent(slug, "article.draft_saved");
    expect(saved.details).toMatchObject({ changed: ["audience"], audience: { from: "students", to: "faculty_staff" } });
    expect(describeAuditEvent({ ...saved, entityId: slug, repeatCount: 1 }).detail)
      .toBe("Changed audience from Students to Faculty and staff.");

    // The editor and history read it from the draft and each revision.
    const admin = await getAdminArticle(slug);
    if (!admin || "trashed" in admin) throw new Error("The article is missing.");
    expect(admin.audience).toBe("students");
    expect(admin.workingDraft?.audience).toBe("faculty_staff");

    // A form without the field keeps the draft's audience.
    await redirected(updateArticle({}, await editForm(slug, topicSlug, { title: "Student guide, renamed" })));
    expect(await audienceOf("article_working_drafts", slug)).toBe("faculty_staff");

    await redirected(updateArticle({}, await editForm(slug, topicSlug, {
      title: "Student guide, renamed", intent: "apply", published: "true",
    })));
    expect(await audienceOf("articles", slug)).toBe("faculty_staff");
    expect((await getArticle(slug))?.audience).toBe("faculty_staff");
    const published = await latestEvent(slug, "article.published");
    expect(published.details).toMatchObject({ changed: ["title", "audience"], audience: { from: "students", to: "faculty_staff" } });

    // Every revision keeps the audience it had, and restoring one brings it back as a working draft.
    const { revisions } = await listArticleRevisions(slug);
    expect(revisions.map(({ audience }) => audience)).toEqual(["faculty_staff", "faculty_staff", "students"]);
    const first = revisions.at(-1)!;
    const before = await tokens(slug);
    await redirected(restoreArticleRevision({}, form({
      originalSlug: slug, updatedToken: before.updatedToken, draftToken: before.draftToken ?? "", revisionId: first.id,
    })));
    expect(await audienceOf("article_working_drafts", slug)).toBe("students");
    expect(await latestEvent(slug, "article.revision_restored")).toMatchObject({
      details: { audience: { from: "faculty_staff", to: "students" } },
    });

    // Duplicate copies the working draft's audience.
    const { updatedToken, draftToken } = await tokens(slug);
    await redirected(duplicateArticle({}, form({ slug, updatedToken, draftToken: draftToken ?? "" })));
    expect(await audienceOf("articles", `${slug}-copy`)).toBe("students");

    // The dashboard lists the live audience.
    expect((await listAdminArticles()).find((article) => article.slug === slug)?.audience).toBe("faculty_staff");
  });

  it("refuse a value the editor doesn't offer, and save nothing", async () => {
    await signInAs("editor");
    const { slug, topicSlug } = await insertArticle({ published: false });
    expect(await updateArticle({}, await editForm(slug, topicSlug, { audience: "staff" })))
      .toEqual({ fieldErrors: { audience: "Choose Everyone, Students only, or Faculty and staff only." } });
    expect(await audienceOf("articles", slug)).toBe("everyone");
  });

  it("go with a student worker's submission, and are published when an editor publishes it", async () => {
    const { slug, topicSlug } = await insertArticle({ published: true, bodyText: "Live body" });
    await signInAs("student_worker", "Sam Student");
    await redirected(updateArticle({}, await editForm(slug, topicSlug, { audience: "students", intent: "submit-review" })));
    expect(await audienceOf("article_working_drafts", slug)).toBe("students");
    expect(await audienceOf("articles", slug)).toBe("everyone");
    const [request] = await queryRows("SELECT 1 FROM article_review_requests WHERE article_slug = $1", [slug]);
    expect(request).toBeTruthy();

    // A student worker can't publish it themselves.
    expect(await updateArticle({}, await editForm(slug, topicSlug, { audience: "students", intent: "apply", published: "true" })))
      .toMatchObject({ error: expect.stringContaining("Student workers can’t publish") });

    await signInAs("editor");
    await redirected(updateArticle({}, await editForm(slug, topicSlug, { intent: "apply", published: "true" })));
    expect(await audienceOf("articles", slug)).toBe("students");
    expect(await latestEvent(slug, "article.published")).toMatchObject({
      details: { audience: { from: "everyone", to: "students" }, submittedBy: "Sam Student" },
    });
  });

  it("round-trip through content export and import, with older files importing for everyone", async () => {
    const admin = await signInAs("admin");
    const topicSlug = await createTopic();
    const { slug } = await insertArticle({ topicSlug, published: true });
    await queryRows("UPDATE articles SET audience = 'faculty_staff' WHERE slug = $1", [slug]);

    const exported = await exportContentTransfer("topic", topicSlug, admin.id);
    if (!("json" in exported)) throw new Error(exported.error);
    const file = JSON.parse(exported.json);
    expect(file.articles[0].audience).toBe("faculty_staff");

    const importFile = async (audience: string | undefined) => {
      const parsed = parseContentTransfer(JSON.stringify({ ...file, articles: [{ ...file.articles[0], audience }] }));
      if ("issues" in parsed) throw new Error(parsed.issues.join("\n"));
      const preview = await planContentTransfer(parsed.data, "update", admin.id, "0".repeat(64));
      if (!("token" in preview) || !preview.token) throw new Error(JSON.stringify(preview));
      return planContentTransfer(parsed.data, "update", admin.id, "0".repeat(64), preview.token);
    };
    // An unchanged file is skipped; a changed audience alone makes it an update, with a revision.
    expect(await importFile("faculty_staff")).toMatchObject({ summary: { articles: { updated: 0, skipped: 1 } } });
    expect(await importFile("students")).toMatchObject({ summary: { articles: { updated: 1, skipped: 0 } } });
    expect(await audienceOf("articles", slug)).toBe("students");
    const [revision] = await queryRows<{ audience: string }>(
      "SELECT audience FROM article_revisions WHERE article_slug = $1 ORDER BY id DESC LIMIT 1", [slug],
    );
    expect(revision.audience).toBe("students");
    // The baseline taken before the first import kept the audience it replaced.
    const [baseline] = await queryRows<{ audience: string }>(
      "SELECT audience FROM article_revisions WHERE article_slug = $1 AND kind = 'baseline'", [slug],
    );
    expect(baseline.audience).toBe("faculty_staff");
    // A file from before audiences were exported describes an article for everyone.
    expect(await importFile(undefined)).toMatchObject({ summary: { articles: { updated: 1 } } });
    expect(await audienceOf("articles", slug)).toBe("everyone");
    // A value the editor doesn't offer is refused.
    expect(parseContentTransfer(JSON.stringify({ ...file, articles: [{ ...file.articles[0], audience: "staff" }] })))
      .toMatchObject({ issues: [expect.stringContaining("for audience")] });
  });

  it("reach the public lists, and the search filter hides only the other group's guides", async () => {
    const term = word();
    const topicSlug = await createTopic();
    const everyone = await insertArticle({ topicSlug, title: `${term} everyone`, published: true });
    const students = await insertArticle({ topicSlug, title: `${term} students`, published: true });
    const staff = await insertArticle({ topicSlug, title: `${term} staff`, published: true });
    await queryRows("UPDATE articles SET audience = 'students' WHERE slug = $1", [students.slug]);
    await queryRows("UPDATE articles SET audience = 'faculty_staff' WHERE slug = $1", [staff.slug]);

    const all = new Map((await getAllArticles()).map((article) => [article.slug, article.audience]));
    expect([all.get(everyone.slug), all.get(students.slug), all.get(staff.slug)]).toEqual(["everyone", "students", "faculty_staff"]);

    const found = async (filter?: "all" | "students" | "faculty-staff") =>
      (await searchArticles(term, 8, filter)).map(({ slug, audience }) => [slug, audience]).sort();
    expect(await found()).toEqual([
      [everyone.slug, "everyone"], [staff.slug, "faculty_staff"], [students.slug, "students"],
    ].sort());
    expect(await found("students")).toEqual([[everyone.slug, "everyone"], [students.slug, "students"]].sort());
    expect(await found("faculty-staff")).toEqual([[everyone.slug, "everyone"], [staff.slug, "faculty_staff"]].sort());
    // The prefix search, for half-typed words, is narrowed too.
    expect((await searchArticles(term.slice(0, 6), 50, "students")).map(({ slug }) => slug)).not.toContain(staff.slug);

    // Related guides and getting started pages carry it for their labels.
    await queryRows(
      "INSERT INTO article_related_guides (article_slug, related_slug, position) VALUES ($1, $2, 1)", [everyone.slug, students.slug],
    );
    expect(await getRelatedGuides(everyone.slug)).toEqual([
      { slug: students.slug, title: `${term} students`, summary: "", audience: "students" },
    ]);
    const group = uniqueSlug("group");
    const [{ id }] = await queryRows<{ id: string }>(
      `INSERT INTO getting_started_groups (slug, title, position, published)
       VALUES ($1, 'Group', (SELECT COALESCE(max(position), 0) + 1 FROM getting_started_groups), true) RETURNING id::text`,
      [group],
    );
    await queryRows("INSERT INTO getting_started_items (group_id, article_slug, position) VALUES ($1, $2, 1)", [id, staff.slug]);
    expect((await getGettingStartedPage(group))?.guides).toEqual([
      { slug: staff.slug, title: `${term} staff`, summary: "", audience: "faculty_staff" },
    ]);
  });
});
