// The audit log, run against PostgreSQL: the real actions and data functions with the session and
// Next.js calls stubbed.
import type { JSONContent } from "@tiptap/core";
import sharp from "sharp";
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
import { createSiteAlert, deleteSiteAlert, endSiteAlert, updateSiteAlert } from "@/lib/admin/alert-actions";
import { recordAudit, type AuditActor, type AuditEvent } from "@/lib/admin/audit";
import { getAdminSession, readAdminSession, saveAdminSignIn, type AdminSession } from "@/lib/admin/auth";
import { exportContentTransfer } from "@/lib/admin/content-transfer-export";
import { parseContentTransfer } from "@/lib/admin/content-transfer-format";
import { planContentTransfer } from "@/lib/admin/content-transfer-import";
import { removeOrphanedImages } from "@/lib/admin/image-cleanup";
import { markArticleReviewed } from "@/lib/admin/review-actions";
import { createTopic as createTopicAction, deleteTopic, updateTopic } from "@/lib/admin/topic-actions";
import { purgeArticle } from "@/lib/admin/trash-actions";
import { AUDIT_RETENTION_DAYS, describeAuditEvent, parseActivityFilters } from "@/lib/audit-events";
import { listActivity } from "@/lib/data/audit-log";
import { queryRows, withTransaction } from "@/lib/postgres";
import { dateToWallTime, wallTimeToDate } from "@/lib/date-format";
import { POST as uploadImage } from "@/app/api/admin/article-images/route";
import { createArticle as insertArticle, createEditor, createTopic, paragraph, revisions, uniqueSlug } from "./fixtures";

vi.mock("@/lib/admin/auth", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/admin/auth")>(),
  getAdminSession: vi.fn(),
  readAdminSession: vi.fn(),
  isAdminOrigin: vi.fn(() => true),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/navigation", () => ({
  RedirectType: { push: "push", replace: "replace" },
  redirect: vi.fn((location: string) => {
    throw new Error(`redirect ${location}`);
  }),
}));
vi.mock("next/server", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/server")>(),
  after: vi.fn(),
}));

type Session = AdminSession & { role: "admin" | "editor" };

/** A topic made by createTopic() as events store it. */
const titled = (slug: string) => ({ slug, title: `Topic ${slug}` });

/** Records an event in a transaction of its own, to set up the log a test reads. */
const recordAuditNow = (actor: AuditActor, event: AuditEvent) => withTransaction((client) => recordAudit(client, actor, event));

async function signInAs(role: "admin" | "editor" = "editor", name = role === "admin" ? "Audit Admin" : "Audit Editor") {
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

type EventRow = {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  entityLabel: string | null;
  actorId: string | null;
  actorName: string | null;
  actorRole: string | null;
  details: Record<string, unknown>;
  repeatCount: number;
  lastOccurredAt: Date | null;
};

function events(where: string, values: unknown[]) {
  return queryRows<EventRow>(
    `SELECT id::text, action, entity_type AS "entityType", entity_id AS "entityId", entity_label AS "entityLabel",
            actor_id::text AS "actorId", actor_name AS "actorName", actor_role AS "actorRole", details,
            repeat_count AS "repeatCount", last_occurred_at AS "lastOccurredAt"
     FROM audit_events WHERE ${where} ORDER BY audit_events.id`,
    values,
  );
}

const byActor = (actorId: string) => events("actor_id = $1", [actorId]);
const actions = (rows: EventRow[]) => rows.map(({ action }) => action);

async function articleTokens(slug: string) {
  const [article] = await queryRows<{ updatedToken: string; reviewToken: string; draftToken: string | null; title: string }>(
    `SELECT to_char(a.updated AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "updatedToken",
            a.review_version::text AS "reviewToken", a.title,
            to_char(d.updated AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "draftToken"
     FROM articles a LEFT JOIN article_working_drafts d ON d.article_slug = a.slug WHERE a.slug = $1`,
    [slug],
  );
  return article;
}

function formOf(fields: Record<string, string | string[]>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    for (const entry of Array.isArray(value) ? value : [value]) form.append(name, entry);
  }
  return form;
}

/** The editor's form for an existing article: unchanged fields, plus whatever the test sets. */
async function editForm(slug: string, topicSlug: string, fields: Record<string, string | string[]> = {}) {
  const tokens = await articleTokens(slug);
  return formOf({
    originalSlug: slug,
    updatedToken: tokens.updatedToken,
    draftToken: tokens.draftToken ?? "",
    slug,
    title: tokens.title,
    summary: "",
    topicSlug,
    intent: "working-draft",
    ...fields,
  });
}

function body(text: string): string {
  return JSON.stringify(paragraph(text) satisfies JSONContent);
}

beforeEach(() => {
  vi.mocked(readAdminSession).mockReset();
  vi.mocked(getAdminSession).mockReset();
});

describe("recordAudit", () => {
  it("writes the event in the caller's transaction, with the actor's name and role at the time", async () => {
    const session = await signInAs("admin", "Pat Admin");
    const slug = uniqueSlug("audited");
    await withTransaction(async (client) => {
      await recordAudit(client, session, {
        action: "article.published",
        entityId: slug,
        entityLabel: "  VPN\nsetup  ",
        details: { title: { from: "VPN", to: "VPN setup" }, sessionToken: "abc", email: "pat@example.edu", bodyText: "Steps" },
      });
      // Not visible to other connections until the transaction commits.
      expect(await events("entity_id = $1", [slug])).toEqual([]);
    });
    expect(await events("entity_id = $1", [slug])).toEqual([expect.objectContaining({
      action: "article.published",
      entityType: "article",
      entityLabel: "VPN setup",
      actorId: session.id,
      actorName: "Pat Admin",
      actorRole: "admin",
      details: { title: { from: "VPN", to: "VPN setup" } },
      repeatCount: 1,
      lastOccurredAt: null,
    })]);
  });

  it("rolls the change back when the event can't be written", async () => {
    const session = await signInAs();
    const slug = uniqueSlug("rolled-back");
    await expect(withTransaction(async (client) => {
      await client.query("INSERT INTO topics (slug, title) VALUES ($1, 'Rolled back')", [slug]);
      await recordAudit(client, session, { action: "Not An Action" as "topic.created", entityId: slug });
    })).rejects.toThrow();
    expect(await queryRows("SELECT 1 FROM topics WHERE slug = $1", [slug])).toEqual([]);
  });

  it("makes a real action fail, and change nothing, when its event can't be written", async () => {
    const session = await signInAs();
    const topicSlug = await createTopic();
    const slug = uniqueSlug("blocked");
    // A trigger refuses this one event, as a full disk or a broken constraint would.
    await queryRows(`CREATE FUNCTION refuse_audit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.entity_id = '${slug}' THEN RAISE EXCEPTION 'audit refused'; END IF; RETURN NEW; END; $$`);
    await queryRows("CREATE TRIGGER refuse_audit BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION refuse_audit()");
    try {
      const result = await run(createArticle({}, formOf({
        slug, title: "Blocked", summary: "", topicSlug, published: "true", body: body("Steps"),
      })));
      expect(result).toEqual({ error: "The article could not be saved. Try again." });
    } finally {
      await queryRows("DROP TRIGGER refuse_audit ON audit_events");
      await queryRows("DROP FUNCTION refuse_audit()");
    }
    expect(await queryRows("SELECT 1 FROM articles WHERE slug = $1", [slug])).toEqual([]);
    expect(await revisions(slug)).toEqual([]);
    expect(await byActor(session.id)).toEqual([]);
  });

  it("keeps the actor's name and role when the account is removed", async () => {
    const session = await signInAs("editor", "Student Worker");
    await recordAuditNow(session, { action: "topic.created", entityId: uniqueSlug("kept"), entityLabel: "Kept" });
    await queryRows("DELETE FROM admin_accounts WHERE id = $1", [session.id]);
    const [row] = await events("actor_name = 'Student Worker' AND entity_label = 'Kept'", []);
    expect(row).toMatchObject({ actorId: null, actorName: "Student Worker", actorRole: "editor" });
  });
});

describe("article actions", () => {
  it("records creating, saving, publishing, unpublishing and trashing an article", async () => {
    const editor = await signInAs("editor");
    const topicSlug = await createTopic();
    const slug = uniqueSlug("lifecycle");

    expect(await run(createArticle({}, formOf({
      slug, title: "VPN setup", summary: "", topicSlug, published: "false", body: body("Version 1"),
    })))).toMatchObject({ redirectedTo: expect.stringContaining(slug) });
    expect(await run(updateArticle({}, await editForm(slug, topicSlug, {
      title: "VPN setup guide", body: body("Version 2"), intent: "apply", published: "true",
    })))).toMatchObject({ redirectedTo: expect.stringContaining("saved=published") });
    expect(await run(unpublishArticle({}, await editForm(slug, topicSlug)))).toMatchObject({
      redirectedTo: expect.stringContaining("saved=unpublished"),
    });

    const admin = await signInAs("admin");
    const tokens = await articleTokens(slug);
    expect(await run(trashArticle({}, formOf({ slug, updatedToken: tokens.updatedToken, draftToken: "" })))).toEqual({
      redirectedTo: "/admin?trashed=1",
    });

    const editorEvents = await byActor(editor.id);
    expect(editorEvents.map(({ action, entityId, entityLabel }) => ({ action, entityId, entityLabel }))).toEqual([
      { action: "article.created", entityId: slug, entityLabel: "VPN setup" },
      { action: "article.published", entityId: slug, entityLabel: "VPN setup guide" },
      { action: "article.unpublished", entityId: slug, entityLabel: "VPN setup guide" },
    ]);
    expect(editorEvents[0].details).toMatchObject({ published: false, topics: [topicSlug], owner: null, revisionId: expect.any(String) });
    expect(editorEvents[1].details).toEqual({
      changed: ["title", "content"],
      title: { from: "VPN setup", to: "VPN setup guide" },
      firstPublish: true,
      revisionId: expect.any(String),
    });
    // Bodies are never copied into the log.
    expect(JSON.stringify(editorEvents)).not.toContain("Version 2");

    expect(await byActor(admin.id)).toEqual([expect.objectContaining({
      action: "article.trashed",
      entityId: slug,
      entityLabel: "VPN setup guide",
      actorRole: "admin",
      details: { wasPublished: false, topics: [topicSlug], workingDraft: false },
    })]);
  });

  it("records a slug change from old to new, and a topic change, as their own events", async () => {
    const editor = await signInAs();
    const [first, second] = [await createTopic(), await createTopic()];
    const { slug } = await insertArticle({ topicSlug: first, published: false, title: "Printing" });
    const renamed = uniqueSlug("renamed");

    await run(updateArticle({}, await editForm(slug, first, {
      slug: renamed, topicSlug: second, additionalTopicSlug: first, intent: "apply", published: "false",
    })));

    const rows = await byActor(editor.id);
    expect(rows.map(({ action, entityId, details }) => ({ action, entityId, details }))).toEqual([
      { action: "article.slug_changed", entityId: renamed, details: { slug: { from: slug, to: renamed } } },
      // With each topic's title at the time, so the log can name it after a rename or deletion.
      {
        action: "article.topics_changed",
        entityId: renamed,
        details: { topics: { from: [titled(first)], to: [titled(second), titled(first)] } },
      },
      { action: "article.draft_saved", entityId: renamed, details: { changed: [], revisionId: expect.any(String) } },
    ]);
  });

  it("records a working draft of a published article, and discarding it, without touching the live slug", async () => {
    const editor = await signInAs();
    const topicSlug = await createTopic();
    const { slug } = await insertArticle({ topicSlug, published: true, title: "Wi-Fi" });
    const draftSlug = uniqueSlug("draft-slug");

    await run(updateArticle({}, await editForm(slug, topicSlug, { slug: draftSlug, body: body("Draft steps") })));
    await run(discardWorkingDraft({}, await editForm(slug, topicSlug)));

    const rows = await byActor(editor.id);
    expect(rows.map(({ action, entityId, details }) => ({ action, entityId, details }))).toEqual([
      {
        action: "article.draft_saved",
        entityId: slug,
        details: { changed: ["slug", "content"], slug: { from: slug, to: draftSlug }, workingDraft: true, revisionId: expect.any(String) },
      },
      { action: "article.draft_discarded", entityId: slug, details: { changed: ["slug", "content"] } },
    ]);
  });

  it("records review owner and date changes, and marking an article reviewed, by name and without email", async () => {
    const editor = await signInAs("editor", "Reviewing Editor");
    const [owner] = await queryRows<{ id: string }>(
      `INSERT INTO admin_accounts (tenant_id, object_id, display_name, email, role)
       SELECT tenant_id, gen_random_uuid(), 'Olive Owner', 'olive@example.edu', 'editor' FROM admin_accounts WHERE id = $1
       RETURNING id::text`,
      [editor.id],
    );
    const topicSlug = await createTopic();
    const { slug } = await insertArticle({ topicSlug, published: true, title: "Email setup" });

    await run(updateArticle({}, await editForm(slug, topicSlug, {
      ownerId: owner.id, reviewDueOn: "2027-06-30", reviewToken: (await articleTokens(slug)).reviewToken,
    })));
    const tokens = await articleTokens(slug);
    expect(await run(markArticleReviewed({}, formOf({
      slug, updatedToken: tokens.updatedToken, reviewToken: tokens.reviewToken, reviewDueOn: "2027-12-31",
    })))).toMatchObject({ redirectedTo: expect.stringContaining("reviewed=1") });

    const rows = await byActor(editor.id);
    expect(rows.map(({ action, details }) => ({ action, details }))).toEqual([
      {
        action: "article.review_settings_changed",
        details: {
          changed: ["owner", "reviewDueOn"],
          owner: { from: null, to: "Olive Owner" },
          reviewDueOn: { from: null, to: "2027-06-30" },
        },
      },
      { action: "article.reviewed", details: { reviewDueOn: { from: "2027-06-30", to: "2027-12-31" } } },
    ]);
    expect(JSON.stringify(rows)).not.toContain("example.edu");
  });

  it("records restoring a revision with the revision it came from", async () => {
    const editor = await signInAs();
    const topicSlug = await createTopic();
    const slug = uniqueSlug("restored");
    await run(createArticle({}, formOf({ slug, title: "Original", summary: "", topicSlug, published: "false", body: body("One") })));
    const [{ id: original }] = await revisions(slug);
    await run(updateArticle({}, await editForm(slug, topicSlug, { title: "Changed", body: body("Two"), intent: "apply", published: "false" })));

    const tokens = await articleTokens(slug);
    await run(restoreArticleRevision({}, formOf({
      originalSlug: slug, updatedToken: tokens.updatedToken, draftToken: "", revisionId: original,
    })));

    const [restored] = (await byActor(editor.id)).filter(({ action }) => action === "article.revision_restored");
    expect(restored).toMatchObject({
      entityId: slug,
      entityLabel: "Original",
      details: {
        changed: ["title", "content"],
        title: { from: "Changed", to: "Original" },
        revisionId: original,
        restoredRevisionId: expect.any(String),
        workingDraft: false,
      },
    });
  });

  it("logs nothing for a save that fails validation", async () => {
    const editor = await signInAs();
    const topicSlug = await createTopic();
    expect(await run(createArticle({}, formOf({ slug: "Not A Slug", title: "", summary: "", topicSlug, published: "false" }))))
      .toHaveProperty("fieldErrors");
    expect(await byActor(editor.id)).toEqual([]);
  });
});

describe("merging draft saves", () => {
  async function draftArticle() {
    const topicSlug = await createTopic();
    const { slug } = await insertArticle({ topicSlug, published: false, title: "Draft" });
    return { slug, topicSlug };
  }

  const saveDraft = async (slug: string, topicSlug: string, text: string, title = "Draft") =>
    run(updateArticle({}, await editForm(slug, topicSlug, { title, body: body(text), intent: "apply", published: "false" })));

  const draftSaves = (slug: string) => events("entity_id = $1 AND action = 'article.draft_saved'", [slug]);

  it("merges one person's repeated saves into one event with a count", async () => {
    await signInAs();
    const { slug, topicSlug } = await draftArticle();
    await saveDraft(slug, topicSlug, "One", "Draft 2");
    await saveDraft(slug, topicSlug, "Two", "Draft 3");
    await saveDraft(slug, topicSlug, "Three", "Draft 4");

    const rows = await draftSaves(slug);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      repeatCount: 3,
      lastOccurredAt: expect.any(Date),
      entityLabel: "Draft 4",
      details: { changed: ["title", "content"], title: { from: "Draft", to: "Draft 4" } },
    });
  });

  it("starts a new event after 30 minutes, for another person, or after another event on the article", async () => {
    const first = await signInAs("editor", "First Editor");
    const { slug, topicSlug } = await draftArticle();
    await saveDraft(slug, topicSlug, "One");
    // 31 minutes later.
    await queryRows(
      "UPDATE audit_events SET occurred_at = occurred_at - interval '31 minutes' WHERE entity_id = $1", [slug],
    );
    await saveDraft(slug, topicSlug, "Two");
    expect((await draftSaves(slug)).map(({ repeatCount }) => repeatCount)).toEqual([1, 1]);

    await saveDraft(slug, topicSlug, "Three");
    expect((await draftSaves(slug)).map(({ repeatCount }) => repeatCount)).toEqual([1, 2]);

    const second = await signInAs("editor", "Second Editor");
    await saveDraft(slug, topicSlug, "Four");
    await recordAuditNow(second, { action: "article.reviewed", entityId: slug, entityLabel: "Draft" });
    await saveDraft(slug, topicSlug, "Five");

    const rows = await draftSaves(slug);
    expect(rows.map(({ actorId, repeatCount }) => [actorId, repeatCount])).toEqual([
      [first.id, 1], [first.id, 2], [second.id, 1], [second.id, 1],
    ]);
  });

  it("starts a new event an hour after the event's first save, however often the person saves", async () => {
    await signInAs();
    const { slug, topicSlug } = await draftArticle();
    await saveDraft(slug, topicSlug, "One");
    await saveDraft(slug, topicSlug, "Two");
    // The first save was 61 minutes ago and the last one 5 minutes ago.
    await queryRows(
      `UPDATE audit_events SET occurred_at = now() - interval '61 minutes', last_occurred_at = now() - interval '5 minutes'
       WHERE entity_id = $1`,
      [slug],
    );
    await saveDraft(slug, topicSlug, "Three");
    expect((await draftSaves(slug)).map(({ repeatCount }) => repeatCount)).toEqual([2, 1]);

    // Up to the hour, saves still merge, and the merged event never spans more than an hour.
    await queryRows(
      `UPDATE audit_events SET occurred_at = now() - interval '59 minutes', last_occurred_at = now() - interval '5 minutes'
       WHERE id = (SELECT max(id) FROM audit_events WHERE entity_id = $1)`,
      [slug],
    );
    await saveDraft(slug, topicSlug, "Four");
    const [, merged] = await queryRows<{ repeatCount: number; withinHour: boolean }>(
      `SELECT repeat_count AS "repeatCount", last_occurred_at - occurred_at <= interval '1 hour' AS "withinHour"
       FROM audit_events WHERE entity_id = $1 AND action = 'article.draft_saved' ORDER BY id`,
      [slug],
    );
    expect(merged).toEqual({ repeatCount: 2, withinHour: true });
  });

  it("starts a new event after an import that changed the article, or that couldn't list every slug it changed", async () => {
    const editor = await signInAs();
    const { slug, topicSlug } = await draftArticle();
    const importEvent = (details: Record<string, unknown>) => recordAuditNow(editor, { action: "content.imported", details: { mode: "update", ...details } });

    await saveDraft(slug, topicSlug, "One");
    await importEvent({ articleSlugs: ["another-article"], topicSlugs: [], slugsListed: true });
    await saveDraft(slug, topicSlug, "Two");
    expect((await draftSaves(slug)).map(({ repeatCount }) => repeatCount)).toEqual([2]);

    await importEvent({ articleSlugs: [slug], topicSlugs: [], slugsListed: true });
    await saveDraft(slug, topicSlug, "Three");
    expect((await draftSaves(slug)).map(({ repeatCount }) => repeatCount)).toEqual([2, 1]);

    await importEvent({ articleSlugs: ["another-article"], topicSlugs: [], slugsListed: false });
    await saveDraft(slug, topicSlug, "Four");
    expect((await draftSaves(slug)).map(({ repeatCount }) => repeatCount)).toEqual([2, 1, 1]);

    await saveDraft(slug, topicSlug, "Five");
    expect((await draftSaves(slug)).map(({ repeatCount }) => repeatCount)).toEqual([2, 1, 2]);
  });
});

describe("topic actions", () => {
  it("records creating, changing (including the sort order) and deleting a topic, with a full snapshot on delete", async () => {
    const admin = await signInAs("admin");
    const slug = uniqueSlug("topic");
    await run(createTopicAction({}, formOf({ slug, title: "Printing", description: "Printers", sortOrder: "3", parentSlug: "" })));
    const [{ xmin }] = await queryRows<{ xmin: string }>("SELECT xmin::text FROM topics WHERE slug = $1", [slug]);
    await run(updateTopic({}, formOf({
      slug, updatedToken: xmin, title: "Printing and scanning", description: "Printers and scanners", sortOrder: "1", parentSlug: "",
    })));
    const [{ xmin: next }] = await queryRows<{ xmin: string }>("SELECT xmin::text FROM topics WHERE slug = $1", [slug]);
    await run(deleteTopic({}, formOf({ slug, updatedToken: next })));

    const rows = await byActor(admin.id);
    expect(rows.map(({ action, entityType, entityId, entityLabel, details }) => ({ action, entityType, entityId, entityLabel, details }))).toEqual([
      { action: "topic.created", entityType: "topic", entityId: slug, entityLabel: "Printing", details: { parentSlug: null, sortOrder: 3, icon: "book-open" } },
      {
        action: "topic.updated",
        entityType: "topic",
        entityId: slug,
        entityLabel: "Printing and scanning",
        details: {
          changed: ["title", "description", "sortOrder"],
          title: { from: "Printing", to: "Printing and scanning" },
          sortOrder: { from: 3, to: 1 },
        },
      },
      {
        action: "topic.deleted",
        entityType: "topic",
        entityId: slug,
        entityLabel: "Printing and scanning",
        details: {
          slug, title: "Printing and scanning", description: "Printers and scanners", sortOrder: 1, parentSlug: null, icon: "book-open",
        },
      },
    ]);
  });
});

describe("alert actions", () => {
  it("records posting, changing, ending and deleting an alert, with a snapshot on delete", async () => {
    const admin = await signInAs("admin");
    const soon = dateToWallTime(new Date(Date.now() + 3_600_000));
    const later = dateToWallTime(new Date(Date.now() + 7_200_000));
    await run(createSiteAlert({}, formOf({ severity: "warning", message: "Maintenance tonight", endsAt: soon })));
    const [{ id, xmin, startsAt }] = await queryRows<{ id: string; xmin: string; startsAt: Date }>(
      "SELECT id::text, xmin::text, starts_at AS \"startsAt\" FROM site_alerts WHERE created_by = $1", [admin.id],
    );
    // The edit form sends back the start it shows, to the minute; an unchanged start isn't a change.
    await run(updateSiteAlert({}, formOf({
      id, updatedToken: xmin, severity: "outage", message: "Maintenance tonight", startsAt: dateToWallTime(startsAt), endsAt: later,
    })));
    await run(endSiteAlert({}, formOf({ id })));
    await run(deleteSiteAlert({}, formOf({ id })));

    const rows = await byActor(admin.id);
    expect(actions(rows)).toEqual(["alert.created", "alert.updated", "alert.ended", "alert.deleted"]);
    expect(rows.every(({ entityType, entityId, entityLabel }) => entityType === "alert" && entityId === id && entityLabel === "Maintenance tonight")).toBe(true);
    expect(rows[0].details).toMatchObject({ severity: "warning", link: false });
    expect(rows[1].details).toMatchObject({ changed: ["severity", "endsAt"], severity: { from: "warning", to: "outage" } });
    expect(rows[2].details).toMatchObject({ changed: ["endsAt"] });
    expect(rows[3].details).toMatchObject({ severity: "outage", message: "Maintenance tonight", linkUrl: null, linkText: null });
  });
});

describe("content transfer, images and sign-in", () => {
  it("records an import with its counts and changed slugs, and an export with its scope", async () => {
    const admin = await signInAs("admin");
    const topicSlug = await createTopic();
    const slug = uniqueSlug("imported");
    const parsed = parseContentTransfer(JSON.stringify({
      format: "unewhaven-kb", version: 1, topics: [],
      articles: [{ slug, title: "Imported", topicSlug, bodyText: "Imported body", published: true }],
    }));
    if ("issues" in parsed) throw new Error(parsed.issues.join("\n"));
    const digest = "0".repeat(64);
    const preview = await planContentTransfer(parsed.data, "skip", admin.id, digest);
    if (!("token" in preview)) throw new Error("Preview failed");
    // A preview changes nothing, so it isn't recorded.
    expect(await byActor(admin.id)).toEqual([]);
    await planContentTransfer(parsed.data, "skip", admin.id, digest, preview.token);
    expect(await exportContentTransfer("topic", topicSlug, admin.id)).toHaveProperty("json");

    const rows = await byActor(admin.id);
    expect(rows.map(({ action, entityType, details }) => ({ action, entityType, details }))).toEqual([
      {
        action: "content.imported",
        entityType: "content",
        details: expect.objectContaining({
          mode: "skip",
          articles: { created: 1, updated: 0, skipped: 0 },
          articleSlugs: [slug],
          topicSlugs: [],
          slugsListed: true,
        }),
      },
      { action: "content.exported", entityType: "content", details: { scope: "topic", topic: titled(topicSlug), topics: 1, articles: 1, images: 0 } },
    ]);
    expect(JSON.stringify(rows)).not.toContain("Imported body");
  });

  it("records an image upload by type and size, and the cleanup of unused images as the system", async () => {
    const editor = await signInAs();
    const form = new FormData();
    const png = await sharp({ create: { width: 2000, height: 1000, channels: 3, background: "#336699" } }).png().toBuffer();
    form.set("image", new File([new Uint8Array(png)], "secret-name.png"));
    const response = await uploadImage(new Request("https://kb.newhaven.edu/api/admin/article-images", { method: "POST", body: form }));
    expect(response.status).toBe(201);
    const { src } = await response.json() as { src: string };
    const id = src.split("/").at(-1);

    const [row] = await byActor(editor.id);
    const [stored] = await queryRows<{ byteSize: number }>('SELECT byte_size AS "byteSize" FROM article_images WHERE id = $1', [id]);
    expect(row).toMatchObject({
      action: "image.uploaded",
      entityType: "image",
      entityId: id,
      details: { contentType: "image/png", bytes: stored.byteSize, originalBytes: png.length, width: 1600, height: 800 },
    });
    expect(JSON.stringify(row)).not.toContain("secret-name");

    await queryRows("UPDATE article_images SET created_at = now() - interval '2 days' WHERE id = $1", [id]);
    const removed = await removeOrphanedImages();
    expect(removed).toBeGreaterThan(0);
    const [cleanup] = (await events("action = 'image.cleanup'", [])).slice(-1);
    expect(cleanup).toMatchObject({ actorId: null, actorName: null, actorRole: null, entityType: "image", details: { removed } });
  });

  it("records an account's first sign-in and a role change, without the email address", async () => {
    const tenantId = crypto.randomUUID();
    const objectId = crypto.randomUUID();
    const signIn = (role: "admin" | "editor") => saveAdminSignIn({
      tenantId, objectId, displayName: "New Person", email: "new.person@example.edu", role,
      tokenHash: crypto.getRandomValues(Buffer.alloc(32)), previousTokenHash: null, expiresAt: new Date(Date.now() + 3_600_000),
    });
    await signIn("editor");
    await signIn("editor");
    await signIn("admin");

    const [{ id }] = await queryRows<{ id: string }>(
      "SELECT id::text FROM admin_accounts WHERE tenant_id = $1 AND object_id = $2", [tenantId, objectId],
    );
    const rows = await events("entity_type = 'account' AND entity_id = $1", [id]);
    expect(rows.map(({ action, actorId, actorRole, entityLabel, details }) => ({ action, actorId, actorRole, entityLabel, details }))).toEqual([
      { action: "account.created", actorId: id, actorRole: "editor", entityLabel: "New Person", details: { role: "editor" } },
      { action: "account.role_changed", actorId: id, actorRole: "admin", entityLabel: "New Person", details: { role: { from: "editor", to: "admin" } } },
    ]);
    expect(JSON.stringify(rows)).not.toContain("example.edu");
  });

  it("records a person whose display name is their email address as an unnamed account", async () => {
    const tenantId = crypto.randomUUID();
    const objectId = crypto.randomUUID();
    await saveAdminSignIn({
      tenantId, objectId, displayName: "no.name@example.edu", email: "no.name@example.edu", role: "editor",
      tokenHash: crypto.getRandomValues(Buffer.alloc(32)), previousTokenHash: null, expiresAt: new Date(Date.now() + 3_600_000),
    });
    const [{ id }] = await queryRows<{ id: string }>(
      "SELECT id::text FROM admin_accounts WHERE tenant_id = $1 AND object_id = $2", [tenantId, objectId],
    );
    const session: Session = { id, displayName: "no.name@example.edu", email: "no.name@example.edu", role: "editor" };
    await recordAuditNow(session, { action: "topic.created", entityId: uniqueSlug("topic"), entityLabel: "Topic" });

    const rows = await byActor(id);
    expect(rows.map(({ action, actorName, entityLabel }) => [action, actorName, entityLabel])).toEqual([
      ["account.created", "Unnamed account", "Unnamed account"],
      ["topic.created", "Unnamed account", "Topic"],
    ]);
    expect(JSON.stringify(rows)).not.toContain("example.edu");
    expect(JSON.stringify(rows)).not.toContain("[email]");
  });
});

describe("listActivity", () => {
  it("sends editors back to the dashboard", async () => {
    await signInAs("editor");
    await expect(listActivity(parseActivityFilters({}))).rejects.toThrow("redirect /admin");
    vi.mocked(getAdminSession).mockResolvedValue(null);
    await expect(listActivity(parseActivityFilters({}))).rejects.toThrow("redirect /admin");
  });

  it(`deletes events older than ${AUDIT_RETENTION_DAYS} days when an administrator reads it`, async () => {
    const admin = await signInAs("admin");
    const [old, kept] = [uniqueSlug("old"), uniqueSlug("kept")];
    await queryRows(
      `INSERT INTO audit_events (occurred_at, actor_id, actor_name, actor_role, action, entity_type, entity_id)
       VALUES (now() - make_interval(days => $3 + 1), $4, 'Audit Admin', 'admin', 'topic.created', 'topic', $1),
              (now() - make_interval(days => $3 - 1), $4, 'Audit Admin', 'admin', 'topic.created', 'topic', $2)`,
      [old, kept, AUDIT_RETENTION_DAYS, admin.id],
    );
    await listActivity(parseActivityFilters({}));
    expect((await byActor(admin.id)).map(({ entityId }) => entityId)).toEqual([kept]);
  });

  it("filters by person, action and date, newest first, with links to items that still exist", async () => {
    const admin = await signInAs("admin");
    const topicSlug = await createTopic();
    await recordAuditNow(admin, { action: "topic.updated", entityId: topicSlug, entityLabel: "Kept topic" });
    await recordAuditNow(admin, { action: "topic.deleted", entityId: "gone-topic", entityLabel: "Gone topic" });
    await recordAuditNow(null, { action: "image.cleanup", details: { removed: 2 } });

    const mine = await listActivity(parseActivityFilters({ actor: admin.id }));
    expect(mine.events.map(({ action, href }) => [action, href])).toEqual([
      ["topic.deleted", null],
      ["topic.updated", `/admin/topics/${topicSlug}`],
    ]);
    expect(mine.people).toContainEqual({ id: admin.id, name: "Audit Admin" });

    const updates = await listActivity(parseActivityFilters({ actor: admin.id, action: "topic.updated" }));
    expect(updates.events.map(({ action }) => action)).toEqual(["topic.updated"]);

    const system = await listActivity(parseActivityFilters({ actor: "system" }));
    expect(system.events[0]).toMatchObject({ action: "image.cleanup", actorId: null, actorName: null });

    const today = dateToWallTime(new Date()).slice(0, 10);
    expect((await listActivity(parseActivityFilters({ actor: admin.id, from: today, to: today }))).events).toHaveLength(2);
    expect((await listActivity(parseActivityFilters({ actor: admin.id, to: "2020-01-01" }))).events).toHaveLength(0);
  });

  it("names topics by title: as recorded for new events, and as they are now for older ones", async () => {
    const admin = await signInAs("admin");
    const [first, second, gone] = [await createTopic(), await createTopic(), uniqueSlug("gone")];
    const article = uniqueSlug("topics");
    // An event recorded before titles were stored names its topics by slug only.
    await queryRows(
      `INSERT INTO audit_events (actor_id, actor_name, actor_role, action, entity_type, entity_id, entity_label, details)
       VALUES ($1, 'Audit Admin', 'admin', 'article.topics_changed', 'article', $2, 'Old event', $3::jsonb)`,
      [admin.id, article, JSON.stringify({ topics: { from: [first, gone], to: [second] } })],
    );
    await withTransaction((client) => recordAudit(client, admin, {
      action: "article.topics_changed", entityId: article, entityLabel: "New event",
      details: { topics: { from: [second], to: [first, gone] } },
    }));
    await queryRows("UPDATE topics SET title = 'Renamed topic' WHERE slug = $1", [first]);

    const { events } = await listActivity(parseActivityFilters({ actor: admin.id }));
    const summaries = events.map((event) => describeAuditEvent(event).summary);
    expect(summaries).toEqual([
      // Recorded with the titles at the time; the gone topic never had one, so it shows its slug.
      `Changed the topics of “New event” from Topic ${second} to Topic ${first}, ${gone}`,
      // Recorded with slugs: the current titles, and the slug of a topic that no longer exists.
      `Changed the topics of “Old event” from Renamed topic, ${gone} to Topic ${second}`,
    ]);
    // The stored details are unchanged by reading them.
    const [stored] = await queryRows<{ details: unknown }>(
      "SELECT details FROM audit_events WHERE entity_id = $1 AND entity_label = 'Old event'", [article],
    );
    expect(stored.details).toEqual({ topics: { from: [first, gone], to: [second] } });
  });

  it("names a topic's parent topic by title", async () => {
    const admin = await signInAs("admin");
    const [parent, slug] = [await createTopic(), uniqueSlug("child")];
    await run(createTopicAction({}, formOf({ slug, title: "Child", description: "", sortOrder: "0", parentSlug: "" })));
    const [{ xmin }] = await queryRows<{ xmin: string }>("SELECT xmin::text FROM topics WHERE slug = $1", [slug]);
    await run(updateTopic({}, formOf({ slug, updatedToken: xmin, title: "Child", description: "", sortOrder: "0", parentSlug: parent })));

    const { events } = await listActivity(parseActivityFilters({ actor: admin.id, action: "topic.updated" }));
    expect(events[0].details).toMatchObject({ parentSlug: { from: null, to: titled(parent) } });
    expect(describeAuditEvent(events[0]).detail).toBe(`Changed parent topic from top level to Topic ${parent}.`);
  });

  it("lists only people in the administrator's own tenant", async () => {
    const admin = await signInAs("admin");
    const [colleague] = await queryRows<{ id: string }>(
      `INSERT INTO admin_accounts (tenant_id, object_id, display_name, role)
       SELECT tenant_id, gen_random_uuid(), 'Same Tenant', 'editor' FROM admin_accounts WHERE id = $1 RETURNING id::text`,
      [admin.id],
    );
    const outsider = await createEditor("Other Tenant");
    const { people } = await listActivity(parseActivityFilters({}));
    expect(people.map(({ id }) => id).sort()).toEqual([admin.id, colleague.id].sort());
    expect(people.map(({ id }) => id)).not.toContain(outsider);
  });

  it("finds a merged draft save by any time from its first save to its last", async () => {
    const admin = await signInAs("admin");
    const at = (wallTime: string) => wallTimeToDate(wallTime) as Date;
    await queryRows(
      `INSERT INTO audit_events (occurred_at, last_occurred_at, repeat_count, actor_id, actor_name, actor_role, action, entity_type, entity_id)
       VALUES ($1, $2, 3, $5, 'Audit Admin', 'admin', 'article.draft_saved', 'article', 'span-across-midnight'),
              ($3, $4, 2, $5, 'Audit Admin', 'admin', 'article.draft_saved', 'article', 'span-before-midnight')`,
      [at("2026-03-10T23:40"), at("2026-03-11T00:30"), at("2026-03-10T22:00"), at("2026-03-10T22:45"), admin.id],
    );
    const ids = async (from: string | undefined, to: string | undefined) =>
      (await listActivity(parseActivityFilters({ actor: admin.id, from, to }))).events.map(({ entityId }) => entityId);

    expect(await ids("2026-03-11", "2026-03-11")).toEqual(["span-across-midnight"]);
    expect(await ids("2026-03-11", undefined)).toEqual(["span-across-midnight"]);
    expect(await ids("2026-03-10", "2026-03-10")).toEqual(["span-across-midnight", "span-before-midnight"]);
    expect(await ids("2026-03-12", "2026-03-12")).toEqual([]);
    expect(await ids(undefined, "2026-03-09")).toEqual([]);
  });

  it("shows an article's activity across its slug changes, but not another article's under a reused slug", async () => {
    await signInAs("editor");
    const topicSlug = await createTopic();
    const original = uniqueSlug("first-name");
    const renamed = uniqueSlug("second-name");
    await run(createArticle({}, formOf({ slug: original, title: "First", summary: "", topicSlug, published: "false", body: body("One") })));
    await run(updateArticle({}, await editForm(original, topicSlug, { slug: renamed, intent: "apply", published: "false" })));
    // Another article takes the freed slug.
    await run(createArticle({}, formOf({ slug: original, title: "Second", summary: "", topicSlug, published: "false", body: body("Two") })));

    await signInAs("admin");
    const history = await listActivity(parseActivityFilters({ article: renamed }));
    expect(history.events.map(({ action, entityId }) => [action, entityId]).reverse()).toEqual([
      ["article.created", original],
      ["article.slug_changed", renamed],
      ["article.draft_saved", renamed],
    ]);
    expect(history.events.every(({ href }) => href === `/admin/articles/${renamed}`)).toBe(true);

    const reused = await listActivity(parseActivityFilters({ article: original }));
    expect(reused.events.map(({ action, entityLabel }) => [action, entityLabel])).toEqual([["article.created", "Second"]]);
  });

  it("starts a copy's activity at its Duplicate, leaving out an earlier article that used its slug", async () => {
    await signInAs("editor");
    const topicSlug = await createTopic();
    const source = uniqueSlug("source");
    await run(createArticle({}, formOf({ slug: source, title: "Source", summary: "", topicSlug, published: "false", body: body("One") })));
    // A draft takes the copy's slug, then moves away from it, which frees it.
    await run(createArticle({}, formOf({ slug: `${source}-copy`, title: "Earlier", summary: "", topicSlug, published: "false", body: body("Two") })));
    await run(updateArticle({}, await editForm(`${source}-copy`, topicSlug, { slug: uniqueSlug("moved"), intent: "apply", published: "false" })));
    const [tokens] = await queryRows<{ updatedToken: string }>(
      `SELECT to_char(updated AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "updatedToken" FROM articles WHERE slug = $1`,
      [source],
    );
    expect(await run(duplicateArticle({}, formOf({ slug: source, updatedToken: tokens.updatedToken, draftToken: "" }))))
      .toEqual({ redirectedTo: `/admin/articles/${source}-copy?saved=duplicated` });

    await signInAs("admin");
    const copy = await listActivity(parseActivityFilters({ article: `${source}-copy` }));
    expect(copy.events.map(({ action, entityLabel, href }) => [action, entityLabel, href])).toEqual([
      ["article.duplicated", "Source (copy)", `/admin/articles/${source}-copy`],
    ]);
    expect(describeAuditEvent(copy.events[0]).summary).toBe("Created “Source (copy)” as a draft copy of “Source”");
  });

  it("doesn't link a permanently deleted article's events to a new article with the same slug", async () => {
    const admin = await signInAs("admin");
    const topicSlug = await createTopic();
    const slug = uniqueSlug("deleted");
    await run(createArticle({}, formOf({ slug, title: "Old", summary: "", topicSlug, published: "false", body: body("One") })));
    const tokens = await articleTokens(slug);
    await run(trashArticle({}, formOf({ slug, updatedToken: tokens.updatedToken, draftToken: "" })));
    // In the trash the article still exists, so its events link to it.
    const trashed = await listActivity(parseActivityFilters({ actor: admin.id }));
    expect(trashed.events.map(({ action, href }) => [action, href])).toEqual([
      ["article.trashed", `/admin/articles/${slug}`],
      ["article.created", `/admin/articles/${slug}`],
    ]);
    const [{ deletedToken }] = await queryRows<{ deletedToken: string }>(
      `SELECT to_char(deleted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "deletedToken" FROM articles WHERE slug = $1`,
      [slug],
    );
    await run(purgeArticle({}, formOf({ slug, deletedToken })));
    await run(createArticle({}, formOf({ slug, title: "New", summary: "", topicSlug, published: "false", body: body("Two") })));

    const { events: rows } = await listActivity(parseActivityFilters({ actor: admin.id }));
    expect(rows.map(({ action, entityLabel, href }) => [action, entityLabel, href])).toEqual([
      ["article.created", "New", `/admin/articles/${slug}`],
      ["article.purged", "Old", null],
      ["article.trashed", "Old", null],
      ["article.created", "Old", null],
    ]);
  });

  it("includes imports that changed the article", async () => {
    const admin = await signInAs("admin");
    const { slug } = await insertArticle();
    await recordAuditNow(admin, { action: "content.imported", details: { mode: "update", articleSlugs: [slug] } });
    const history = await listActivity(parseActivityFilters({ article: slug }));
    expect(history.events.map(({ action }) => action)).toEqual(["content.imported"]);
  });

  it("pages through the log", async () => {
    const admin = await signInAs("admin");
    await queryRows(
      `INSERT INTO audit_events (actor_id, actor_name, actor_role, action, entity_type, entity_id, occurred_at)
       SELECT $1, 'Audit Admin', 'admin', 'topic.updated', 'topic', 'paged-' || n, now() - n * interval '1 second'
       FROM generate_series(1, 51) AS n`,
      [admin.id],
    );
    const first = await listActivity(parseActivityFilters({ actor: admin.id }));
    expect(first.events).toHaveLength(50);
    expect(first.hasMore).toBe(true);
    expect(first.events[0].entityId).toBe("paged-1");
    const second = await listActivity(parseActivityFilters({ actor: admin.id, page: "2" }));
    expect(second.events.map(({ entityId }) => entityId)).toEqual(["paged-51"]);
    expect(second.hasMore).toBe(false);
  });
});
