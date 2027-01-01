import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getAdminSession, readAdminSession } from "@/lib/admin/auth";
import { getManagedGettingStartedGroup, listManagedGettingStartedGroups } from "@/lib/admin/getting-started";
import {
  createGettingStartedGroup,
  deleteGettingStartedGroup,
  moveGettingStartedGroup,
  updateGettingStartedGroup,
} from "@/lib/admin/getting-started-actions";
import { getGettingStartedGroups, getGettingStartedPage } from "@/lib/data/getting-started";
import { queryRows } from "@/lib/postgres";
import { signInAs } from "./actions";
import { createArticle, formOf, uniqueSlug } from "./fixtures";
import { saveDuringImport } from "./import-lock";

const { cacheLife, cacheTag, updateTag, revalidatePath } = vi.hoisted(() => ({
  cacheLife: vi.fn(), cacheTag: vi.fn(), updateTag: vi.fn(), revalidatePath: vi.fn(),
}));
vi.mock("next/cache", () => ({ cacheLife, cacheTag, updateTag, revalidatePath }));
vi.mock("@/lib/admin/auth", () => ({ getAdminSession: vi.fn(), readAdminSession: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((location: string) => {
    throw new Error(`redirect ${location}`);
  }),
}));

function pageForm(slug: string, guides: string[], extra: Record<string, string> = {}) {
  return formOf({ title: `Group ${slug}`, slug, kind: "page", intro: "Placeholder intro.", guideSlugs: JSON.stringify(guides), ...extra });
}

async function groupId(slug: string) {
  const [row] = await queryRows<{ id: string }>("SELECT id::text FROM getting_started_groups WHERE slug = $1", [slug]);
  return row?.id;
}

async function token(id: string) {
  const [row] = await queryRows<{ token: string }>("SELECT xmin::text AS token FROM getting_started_groups WHERE id = $1", [id]);
  return row.token;
}

async function order() {
  return (await queryRows<{ slug: string }>("SELECT slug FROM getting_started_groups ORDER BY position, id")).map(({ slug }) => slug);
}

function events(id: string) {
  return queryRows<{ action: string; entityLabel: string; details: Record<string, unknown>; actorRole: string }>(
    `SELECT action, entity_label AS "entityLabel", details, actor_role AS "actorRole" FROM audit_events
     WHERE entity_type = 'getting_started' AND entity_id = $1 ORDER BY id`,
    [id],
  );
}

// These tests need no other groups: they give one the slug of the schema's Students link and count
// every group. But the groups belong to the whole site, and other files read, count and add them in
// the same database (the files run one at a time, in no fixed order). So the file keeps the groups
// and guide lists it finds, empties the table before each test, and puts them back when it ends.
let found: { groups: string; items: string };
beforeAll(async () => {
  [found] = await queryRows<{ groups: string; items: string }>(
    `SELECT (SELECT COALESCE(json_agg(g), '[]') FROM getting_started_groups g)::text AS groups,
            (SELECT COALESCE(json_agg(i), '[]') FROM getting_started_items i)::text AS items`,
  );
});
afterAll(async () => {
  await queryRows("TRUNCATE getting_started_groups CASCADE");
  await queryRows(
    `INSERT INTO getting_started_groups OVERRIDING SYSTEM VALUE
     SELECT * FROM json_populate_recordset(NULL::getting_started_groups, $1::json)`,
    [found.groups],
  );
  await queryRows(
    "INSERT INTO getting_started_items SELECT * FROM json_populate_recordset(NULL::getting_started_items, $1::json)",
    [found.items],
  );
});

beforeEach(async () => {
  // Also empties getting_started_items.
  await queryRows("TRUNCATE getting_started_groups CASCADE");
  for (const mock of [cacheLife, cacheTag, updateTag, revalidatePath]) mock.mockClear();
  vi.mocked(getAdminSession).mockReset();
  vi.mocked(readAdminSession).mockReset();
});

describe("getting started actions", () => {
  it("lets an editor create a page and a link, adds each at the end, and records it", async () => {
    const editor = await signInAs("editor");
    const duo = await createArticle({ title: "Set up Duo" });
    const wifi = await createArticle({ title: "Connect to Wi-Fi" });
    const slug = uniqueSlug("faculty");

    await expect(createGettingStartedGroup({}, pageForm(slug, [wifi.slug, duo.slug], { published: "on" })))
      .rejects.toThrow("redirect /admin/getting-started?saved=created");
    await expect(createGettingStartedGroup({}, formOf({ title: "Students", slug: "students", kind: "link", externalUrl: "https://example.edu/new/" })))
      .rejects.toThrow("redirect");
    expect(await order()).toEqual([slug, "students"]);
    expect(updateTag).toHaveBeenCalledWith("getting-started");
    expect(revalidatePath).toHaveBeenCalledWith("/getting-started");
    expect(revalidatePath).toHaveBeenCalledWith("/getting-started/[slug]", "page");

    const id = (await groupId(slug))!;
    const group = await getManagedGettingStartedGroup(id);
    expect(group).toMatchObject({ slug, published: true, externalUrl: null, guideSlugs: [wifi.slug, duo.slug], publishedGuideCount: 2 });
    expect(await events(id)).toEqual([{
      action: "getting_started.created",
      entityLabel: `Group ${slug}`,
      actorRole: editor.role,
      details: { slug, kind: "page", published: true, guides: ["Connect to Wi-Fi", "Set up Duo"] },
    }]);
  });

  it("refuses a repeated slug, a missing guide and student workers", async () => {
    await signInAs("editor");
    const { slug: guide } = await createArticle();
    const slug = uniqueSlug("group");
    await expect(createGettingStartedGroup({}, pageForm(slug, [guide]))).rejects.toThrow("redirect");
    expect(await createGettingStartedGroup({}, pageForm(slug, [guide]))).toEqual({
      fieldErrors: { slug: "Another group already uses this URL slug." },
    });
    expect(await createGettingStartedGroup({}, pageForm(uniqueSlug("other"), [uniqueSlug("missing")]))).toEqual({
      fieldErrors: { guideSlugs: expect.stringContaining("A chosen guide was deleted") },
    });

    await signInAs("student_worker");
    expect(await createGettingStartedGroup({}, pageForm(uniqueSlug("student"), [guide])))
      .toEqual({ error: "Only editors and administrators can change getting started groups." });
    expect(await moveGettingStartedGroup(await groupId(slug), "up"))
      .toEqual({ error: "Only editors and administrators can change getting started groups." });
    const id = (await groupId(slug))!;
    expect(await updateGettingStartedGroup({}, formOf({
      id, updatedToken: await token(id), title: "Renamed by a student", kind: "link", externalUrl: "https://example.edu/",
    }))).toEqual({ error: "Only editors and administrators can change getting started groups." });
    expect(await queryRows("SELECT title FROM getting_started_groups WHERE id = $1", [id])).toEqual([{ title: `Group ${slug}` }]);
    await expect(listManagedGettingStartedGroups()).rejects.toThrow("redirect /admin");

    vi.mocked(readAdminSession).mockResolvedValue(null);
    expect(await createGettingStartedGroup({}, pageForm(uniqueSlug("signed-out"), [guide]))).toMatchObject({ signInRequired: true });
    expect(await queryRows("SELECT 1 FROM getting_started_groups")).toHaveLength(1);
  });

  it("follows a guide renamed since the form loaded", async () => {
    await signInAs("admin");
    const { slug: old } = await createArticle({ published: true });
    const renamed = uniqueSlug("renamed");
    await queryRows("UPDATE articles SET slug = $2 WHERE slug = $1", [old, renamed]);
    const slug = uniqueSlug("group");
    await expect(createGettingStartedGroup({}, pageForm(slug, [old]))).rejects.toThrow("redirect");
    expect((await getManagedGettingStartedGroup((await groupId(slug))!))?.guideSlugs).toEqual([renamed]);
  });

  it("saves changes, refuses a stale form, and records what changed", async () => {
    await signInAs("editor");
    const duo = await createArticle({ title: "Set up Duo" });
    const slug = uniqueSlug("group");
    await expect(createGettingStartedGroup({}, pageForm(slug, [duo.slug]))).rejects.toThrow("redirect");
    const id = (await groupId(slug))!;
    const stale = await token(id);

    await expect(updateGettingStartedGroup({}, formOf({
      id, updatedToken: stale, title: "Renamed", kind: "link", externalUrl: "https://example.edu/start", intro: "", published: "on",
    }))).rejects.toThrow("redirect /admin/getting-started?saved=updated");
    expect(await getManagedGettingStartedGroup(id)).toMatchObject({
      slug, title: "Renamed", externalUrl: "https://example.edu/start", published: true, guideSlugs: [],
    });
    expect((await events(id)).at(-1)).toEqual(expect.objectContaining({
      action: "getting_started.updated",
      details: {
        changed: ["title", "intro", "kind", "guides", "published"],
        title: { from: `Group ${slug}`, to: "Renamed" },
        kind: { from: "page", to: "link" },
        guides: { from: ["Set up Duo"], to: [] },
        published: { from: false, to: true },
      },
    }));

    expect(await updateGettingStartedGroup({}, formOf({ id, updatedToken: stale, title: "Again", kind: "link", externalUrl: "https://example.edu/" })))
      .toEqual({ error: "This group changed or was removed. Reload the page before trying again." });
  });

  it("waits for an import that is changing the groups instead of deadlocking with it", async () => {
    await signInAs("editor");
    const duo = await createArticle({ title: "Set up Duo" });
    const slug = uniqueSlug("group");
    await expect(createGettingStartedGroup({}, pageForm(slug, [duo.slug]))).rejects.toThrow("redirect");
    const id = (await groupId(slug))!;
    const before = await token(id);

    // The import changed the group first, so the form is stale once the save gets its turn.
    expect(await saveDuringImport("getting_started_groups", id, () => updateGettingStartedGroup({}, pageForm(slug, [duo.slug], {
      id, updatedToken: before, title: "Renamed",
    })))).toEqual({ error: "This group changed or was removed. Reload the page before trying again." });
  }, 15_000);

  it("moves groups up and down, closing gaps, and does nothing past either end", async () => {
    await signInAs("editor");
    const slugs = [uniqueSlug("a"), uniqueSlug("b"), uniqueSlug("c")];
    for (const slug of slugs) {
      await expect(createGettingStartedGroup({}, formOf({ title: slug, slug, kind: "link", externalUrl: "https://example.edu/" })))
        .rejects.toThrow("redirect");
    }
    const [a, b, c] = await Promise.all(slugs.map(groupId)) as string[];
    // A deleted group leaves a gap.
    await queryRows("UPDATE getting_started_groups SET position = 7 WHERE id = $1", [c]);

    expect(await moveGettingStartedGroup(c, "up")).toEqual({ position: 2, count: 3 });
    expect(await order()).toEqual([slugs[0], slugs[2], slugs[1]]);
    expect((await queryRows<{ position: number }>("SELECT position FROM getting_started_groups ORDER BY position")).map(({ position }) => position))
      .toEqual([1, 2, 3]);
    expect(await moveGettingStartedGroup(a, "up")).toEqual({ position: 1, count: 3 });
    expect(await moveGettingStartedGroup(b, "down")).toEqual({ position: 3, count: 3 });
    expect(await moveGettingStartedGroup(a, "down")).toEqual({ position: 2, count: 3 });
    expect(await order()).toEqual([slugs[2], slugs[0], slugs[1]]);
    expect((await events(c)).at(-1)).toMatchObject({ action: "getting_started.moved", details: { position: { from: 3, to: 2 } } });

    expect(await moveGettingStartedGroup(a, "sideways")).toMatchObject({ error: expect.any(String) });
    expect(await moveGettingStartedGroup("999999", "up")).toMatchObject({ error: expect.any(String) });
  });

  it("lets only administrators delete, keeping the guides and recording what the group had", async () => {
    await signInAs("editor");
    const { slug: guide } = await createArticle();
    const slug = uniqueSlug("group");
    await expect(createGettingStartedGroup({}, pageForm(slug, [guide]))).rejects.toThrow("redirect");
    const id = (await groupId(slug))!;
    expect(await deleteGettingStartedGroup({}, formOf({ id }))).toEqual({ error: "Only administrators can delete getting started groups." });

    await signInAs("admin");
    await expect(deleteGettingStartedGroup({}, formOf({ id }))).rejects.toThrow("redirect /admin/getting-started?saved=deleted");
    expect(await groupId(slug)).toBeUndefined();
    expect(await queryRows("SELECT 1 FROM getting_started_items WHERE group_id = $1", [id])).toEqual([]);
    expect(await queryRows("SELECT 1 FROM articles WHERE slug = $1", [guide])).toHaveLength(1);
    expect((await events(id)).at(-1)).toMatchObject({
      action: "getting_started.deleted",
      details: { slug, kind: "page", published: false, guides: [guide], intro: "Placeholder intro." },
    });
    expect(await deleteGettingStartedGroup({}, formOf({ id }))).toEqual({ error: "This group was already deleted. Reload the page." });
  });

  it("keeps a deleted group's whole intro and link for the Activity page", async () => {
    await signInAs("admin");
    const intro = `Placeholder intro.\n\n${"x".repeat(780)}`;
    const externalUrl = `https://example.edu/${"y".repeat(1500)}`;
    const [page, link] = [uniqueSlug("long"), uniqueSlug("link")];
    await expect(createGettingStartedGroup({}, pageForm(page, [], { intro }))).rejects.toThrow("redirect");
    await expect(createGettingStartedGroup({}, formOf({ title: "Link", slug: link, kind: "link", externalUrl }))).rejects.toThrow("redirect");
    const [pageId, linkId] = [(await groupId(page))!, (await groupId(link))!];
    for (const id of [pageId, linkId]) {
      await expect(deleteGettingStartedGroup({}, formOf({ id }))).rejects.toThrow("redirect");
    }
    expect((await events(pageId)).at(-1)).toMatchObject({ action: "getting_started.deleted", details: { intro, guides: [] } });
    expect((await events(linkId)).at(-1)).toMatchObject({ action: "getting_started.deleted", details: { kind: "link", externalUrl } });
  });
});

describe("the public getting started data", () => {
  it("lists published groups in order, leaving out unpublished guides and pages with none published", async () => {
    await signInAs("editor");
    const live = await createArticle({ title: "Live guide", published: true });
    const draft = await createArticle({ title: "Draft guide", published: false });
    const [shown, empty, hidden, link] = [uniqueSlug("shown"), uniqueSlug("empty"), uniqueSlug("hidden"), uniqueSlug("link")];
    for (const created of [
      pageForm(shown, [draft.slug, live.slug], { published: "on" }),
      pageForm(empty, [draft.slug], { published: "on" }),
      pageForm(hidden, [live.slug]),
      formOf({ title: "Link", slug: link, kind: "link", externalUrl: "https://example.edu/", published: "on" }),
    ]) {
      await expect(createGettingStartedGroup({}, created)).rejects.toThrow("redirect");
    }

    expect(await getGettingStartedGroups()).toEqual([
      { slug: shown, title: `Group ${shown}`, intro: "Placeholder intro.", externalUrl: null, guideCount: 1 },
      { slug: link, title: "Link", intro: "", externalUrl: "https://example.edu/", guideCount: 0 },
    ]);
    expect(cacheTag).toHaveBeenCalledWith("getting-started", "articles");
    expect(cacheLife).toHaveBeenCalledWith("days");

    expect(await getGettingStartedPage(shown)).toEqual({
      slug: shown, title: `Group ${shown}`, intro: "Placeholder intro.", guides: [{ slug: live.slug, title: "Live guide", summary: "", audience: "everyone" }],
    });
    // Still found with no guides, so a saved link to it works.
    expect(await getGettingStartedPage(empty)).toMatchObject({ slug: empty, guides: [] });

    // Unpublished groups, links and made-up slugs have no page, and aren't cached.
    for (const slug of [hidden, link, uniqueSlug("missing"), "bad\0slug"]) {
      cacheLife.mockClear();
      cacheTag.mockClear();
      expect(await getGettingStartedPage(slug), slug).toBeNull();
      expect(cacheLife.mock.calls, slug).toEqual([[{ revalidate: 0, expire: 0 }]]);
      expect(cacheTag, slug).not.toHaveBeenCalled();
    }

    // A guide moved to the trash drops off; a renamed one stays; one deleted for good is removed.
    await queryRows(
      "UPDATE articles SET published = false, deleted_at = now(), was_published = true WHERE slug = $1",
      [live.slug],
    );
    expect((await getGettingStartedGroups()).map(({ slug }) => slug)).toEqual([link]);
    await queryRows("UPDATE articles SET deleted_at = NULL, was_published = NULL, published = true WHERE slug = $1", [live.slug]);
    const renamed = uniqueSlug("renamed");
    await queryRows("UPDATE articles SET slug = $2 WHERE slug = $1", [live.slug, renamed]);
    expect((await getGettingStartedPage(shown))?.guides.map(({ slug }) => slug)).toEqual([renamed]);
    await queryRows("DELETE FROM articles WHERE slug = $1", [renamed]);
    expect((await getManagedGettingStartedGroup((await groupId(shown))!))?.guideSlugs).toEqual([draft.slug]);
  });
});
