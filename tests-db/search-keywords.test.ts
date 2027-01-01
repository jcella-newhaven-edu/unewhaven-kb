// Search keywords on articles and the search synonym groups administrators manage, against
// PostgreSQL with the session and Next.js cache calls stubbed.
import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createArticle, duplicateArticle, restoreArticleRevision, updateArticle } from "@/lib/admin/article-actions";
import { getAdminSession, readAdminSession, type AdminSession } from "@/lib/admin/auth";
import { exportContentTransfer } from "@/lib/admin/content-transfer-export";
import { parseContentTransfer } from "@/lib/admin/content-transfer-format";
import { planContentTransfer } from "@/lib/admin/content-transfer-import";
import { createSynonymGroup, deleteSynonymGroup, updateSynonymGroup } from "@/lib/admin/synonym-actions";
import { listActivity } from "@/lib/data/audit-log";
import { searchArticles } from "@/lib/data/search";
import { getSearchSynonymGroups, getSynonymGroup, listSynonymGroups, SEARCH_SYNONYMS_TAG } from "@/lib/data/search-synonyms";
import { parseActivityFilters } from "@/lib/audit-events";
import { queryRows } from "@/lib/postgres";
import { createArticle as insertArticle, createEditor, createTopic, uniqueSlug } from "./fixtures";
import { saveDuringImport } from "./import-lock";

const { cacheLife, cacheTag, updateTag } = vi.hoisted(() => ({ cacheLife: vi.fn(), cacheTag: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/cache", () => ({ cacheLife, cacheTag, updateTag, revalidatePath: vi.fn() }));
vi.mock("@/lib/admin/auth", () => ({ getAdminSession: vi.fn(), readAdminSession: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((location: string) => {
    throw new Error(`redirect ${location}`);
  }),
  unstable_rethrow: vi.fn(),
}));

/** A made-up word no other test's article uses, in letters only so the English stemmer leaves it alone. */
function word() {
  return `zq${[...randomBytes(8)].map((byte) => String.fromCharCode(97 + (byte % 26))).join("")}`;
}

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

async function signInAs(role: "admin" | "editor") {
  const id = await createEditor(`Keyword ${role}`, role);
  const session: AdminSession = { id, displayName: `Keyword ${role}`, email: null, role };
  vi.mocked(readAdminSession).mockResolvedValue(session);
  vi.mocked(getAdminSession).mockResolvedValue(session);
  return id;
}

/** Runs a server action, which ends by redirecting on success. */
async function redirected(result: Promise<unknown>) {
  await expect(result).rejects.toThrow(/^redirect /);
}

async function slugsFor(query: string) {
  return (await searchArticles(query)).map(({ slug }) => slug);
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

async function editForm(slug: string, topicSlug: string, fields: Record<string, string>) {
  const { updatedToken, draftToken } = await articleTokens(slug);
  const [current] = await queryRows<{ title: string }>("SELECT title FROM articles WHERE slug = $1", [slug]);
  return form({
    originalSlug: slug, updatedToken, draftToken: draftToken ?? "", slug, title: current.title, summary: "",
    topicSlug, intent: "working-draft", ...fields,
  });
}

async function keywordsOf(table: "articles" | "article_working_drafts", slug: string) {
  const column = table === "articles" ? "slug" : "article_slug";
  const [row] = await queryRows<{ keywords: string[] }>(`SELECT keywords FROM ${table} WHERE ${column} = $1`, [slug]);
  return row?.keywords ?? null;
}

beforeEach(() => {
  cacheLife.mockClear();
  cacheTag.mockClear();
  updateTag.mockClear();
  vi.mocked(readAdminSession).mockReset();
  vi.mocked(getAdminSession).mockReset();
});

describe("search keywords", () => {
  it("find a published article by a keyword that appears nowhere else in it, ranked like a title match", async () => {
    const term = word();
    const { slug } = await insertArticle({ title: "Connect to the campus network", published: true });
    // Titled to sort first, so only the keyword's weight can put the other article ahead of it.
    const { slug: mentions } = await insertArticle({ title: "Accounts", bodyText: `Unrelated text, then ${term} once.`, published: true });
    expect(await slugsFor(term)).toEqual([mentions]);

    await queryRows("UPDATE articles SET keywords = $2 WHERE slug = $1", [slug, ["Remote access", term]]);
    // The keyword weighs like the title, so it comes before an article that only mentions the word.
    expect(await slugsFor(term)).toEqual([slug, mentions]);
    expect(await slugsFor(`${term.toUpperCase()}`)).toEqual([slug, mentions]);
    // A keyword of several words is searched like any other text.
    expect(await slugsFor("remote access")).toContain(slug);
    // The vector is generated, so a change applies to the next search, and drafts are never found.
    await queryRows("UPDATE articles SET published = false WHERE slug = $1", [slug]);
    expect(await slugsFor(term)).toEqual([mentions]);
  });

  it("go through the working draft, revisions and publishing, so a live article's search changes only when published", async () => {
    await signInAs("editor");
    const topicSlug = await createTopic();
    const slug = uniqueSlug("keyworded");
    const first = word();
    await redirected(createArticle({}, form({
      slug, title: "Keyword guide", summary: "", topicSlug, published: "true", intent: "apply",
      keywords: `${first}, Remote Access, remote access`,
      body: JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Steps." }] }] }),
    })));
    expect(await keywordsOf("articles", slug)).toEqual([first, "Remote Access"]);
    expect(await slugsFor(first)).toEqual([slug]);

    // Saving a working draft of the live article keeps the new keywords private.
    const second = word();
    await redirected(updateArticle({}, await editForm(slug, topicSlug, { keywords: second })));
    expect(await keywordsOf("article_working_drafts", slug)).toEqual([second]);
    expect(await keywordsOf("articles", slug)).toEqual([first, "Remote Access"]);
    expect(await slugsFor(second)).toEqual([]);
    const [draftEvent] = await queryRows<{ details: { changed: string[]; keywords: unknown } }>(
      "SELECT details FROM audit_events WHERE entity_id = $1 AND action = 'article.draft_saved' ORDER BY id DESC LIMIT 1", [slug],
    );
    expect(draftEvent.details).toMatchObject({ changed: ["keywords"], keywords: { from: [first, "Remote Access"], to: [second] } });

    // A form without the field, such as an older page, keeps the working draft's keywords.
    await redirected(updateArticle({}, await editForm(slug, topicSlug, { title: "Keyword guide, renamed" })));
    expect(await keywordsOf("article_working_drafts", slug)).toEqual([second]);

    await redirected(updateArticle({}, await editForm(slug, topicSlug, { title: "Keyword guide, renamed", intent: "apply", published: "true" })));
    expect(await keywordsOf("articles", slug)).toEqual([second]);
    expect(await slugsFor(second)).toEqual([slug]);
    expect(await slugsFor(first)).toEqual([]);

    // Every revision keeps the keywords it had, and restoring one brings them back.
    const history = await queryRows<{ id: string; keywords: string[] }>(
      // Qualified, since a bare id would sort by the text column, which puts "100" before "99".
      "SELECT id::text, keywords FROM article_revisions WHERE article_slug = $1 ORDER BY article_revisions.id", [slug],
    );
    expect(history[0].keywords).toEqual([first, "Remote Access"]);
    expect(history.at(-1)!.keywords).toEqual([second]);
    const beforeRestore = await articleTokens(slug);
    await redirected(restoreArticleRevision({}, form({
      originalSlug: slug, updatedToken: beforeRestore.updatedToken, draftToken: beforeRestore.draftToken ?? "", revisionId: history[0].id,
    })));
    expect(await keywordsOf("article_working_drafts", slug)).toEqual([first, "Remote Access"]);

    // Duplicate copies the working draft's keywords.
    const { updatedToken, draftToken } = await articleTokens(slug);
    await redirected(duplicateArticle({}, form({ slug, updatedToken, draftToken: draftToken ?? "" })));
    expect(await keywordsOf("articles", `${slug}-copy`)).toEqual([first, "Remote Access"]);
  });

  it("are refused past 20 or longer than 40 characters, and nothing is saved", async () => {
    await signInAs("editor");
    const { slug, topicSlug } = await insertArticle({ published: false });
    const many = Array.from({ length: 21 }, (_, index) => `k${index}`).join(", ");
    expect(await updateArticle({}, await editForm(slug, topicSlug, { keywords: many })))
      .toEqual({ fieldErrors: { keywords: "Use up to 20 keywords. There are 21." } });
    expect(await updateArticle({}, await editForm(slug, topicSlug, { keywords: "a".repeat(41) })))
      .toEqual({ fieldErrors: { keywords: `Keep each keyword to 40 characters or fewer. Shorten “${"a".repeat(41)}”.` } });
    expect(await keywordsOf("articles", slug)).toEqual([]);
  });

  it("round-trip through content export and import", async () => {
    const admin = await createEditor("Keyword exporter", "admin");
    const topicSlug = await createTopic();
    const { slug } = await insertArticle({ topicSlug, published: true });
    await queryRows("UPDATE articles SET keywords = $2 WHERE slug = $1", [slug, ["GlobalProtect", "remote access"]]);

    const exported = await exportContentTransfer("topic", topicSlug, admin);
    if (!("json" in exported)) throw new Error(exported.error);
    const file = JSON.parse(exported.json);
    expect(file.articles[0].keywords).toEqual(["GlobalProtect", "remote access"]);

    // An unchanged file is skipped; changed keywords alone make it an update.
    const importFile = async (keywords: string[] | undefined) => {
      const parsed = parseContentTransfer(JSON.stringify({ ...file, articles: [{ ...file.articles[0], keywords }] }));
      if ("issues" in parsed) throw new Error(parsed.issues.join("\n"));
      const preview = await planContentTransfer(parsed.data, "update", admin, "0".repeat(64));
      if (!("token" in preview) || !preview.token) throw new Error(JSON.stringify(preview));
      return planContentTransfer(parsed.data, "update", admin, "0".repeat(64), preview.token);
    };
    expect(await importFile(["GlobalProtect", "remote access"])).toMatchObject({ summary: { articles: { updated: 0, skipped: 1 } } });
    expect(await importFile(["VPN"])).toMatchObject({ summary: { articles: { updated: 1, skipped: 0 } } });
    expect(await keywordsOf("articles", slug)).toEqual(["VPN"]);
    const [revision] = await queryRows<{ keywords: string[] }>(
      "SELECT keywords FROM article_revisions WHERE article_slug = $1 ORDER BY id DESC LIMIT 1", [slug],
    );
    expect(revision.keywords).toEqual(["VPN"]);
    // A file from before keywords were exported describes an article with none.
    expect(await importFile(undefined)).toMatchObject({ summary: { articles: { updated: 1 } } });
    expect(await keywordsOf("articles", slug)).toEqual([]);
  });
});

describe("search synonym groups", () => {
  it("are read from the database, cached for hours under their own tag", async () => {
    const [one, two] = [word(), word()];
    const [group] = await queryRows<{ id: string }>(
      "INSERT INTO search_synonym_groups (terms) VALUES ($1) RETURNING id::text", [[one, two]],
    );
    expect(await getSearchSynonymGroups()).toContainEqual([one, two]);
    expect(cacheLife.mock.calls).toEqual([["hours"]]);
    expect(cacheTag.mock.calls).toEqual([[SEARCH_SYNONYMS_TAG]]);
    await queryRows("DELETE FROM search_synonym_groups WHERE id = $1", [group.id]);
  });

  it("start with the groups that used to be built in", async () => {
    const groups = await getSearchSynonymGroups();
    expect(groups).toContainEqual(["wifi", "wi-fi", "wireless", "wi fi"]);
    expect(groups).toContainEqual(
      ["mfa", "2fa", "authenticator", "multifactor", "twofactor", "multi factor authentication", "two factor authentication"],
    );
  });

  it("let search find an article by another term of a group, after the articles that match, until the group goes", async () => {
    await signInAs("admin");
    const [typed, other] = [word(), word()];
    const { slug: direct } = await insertArticle({ title: `About ${typed}`, published: true });
    const { slug: synonym } = await insertArticle({ title: `Set up ${other}`, published: true });
    expect(await slugsFor(typed)).toEqual([direct]);

    await redirected(createSynonymGroup({}, form({ terms: `${typed.toUpperCase()}, ${other}` })));
    expect(updateTag).toHaveBeenCalledWith(SEARCH_SYNONYMS_TAG);
    expect(await slugsFor(typed)).toEqual([direct, synonym]);
    // Quoted and excluding searches are taken as typed.
    expect(await slugsFor(`"${typed}"`)).toEqual([direct]);

    const [group] = (await listSynonymGroups()).filter(({ terms }) => terms.includes(typed));
    expect(group).toMatchObject({ terms: [typed, other], updatedByName: "Keyword admin" });
    updateTag.mockClear();
    await redirected(deleteSynonymGroup({}, form({ id: group.id })));
    expect(updateTag).toHaveBeenCalledWith(SEARCH_SYNONYMS_TAG);
    expect(await slugsFor(typed)).toEqual([direct]);
  });

  it("are added, changed and deleted by administrators, with each change in the Activity log", async () => {
    await signInAs("admin");
    const [a, b, c] = [word(), word(), word()];

    expect(await createSynonymGroup({}, form({ terms: a }))).toEqual({
      fieldErrors: { terms: "Enter at least 2 different terms, separated by commas." },
    });
    await redirected(createSynonymGroup({}, form({ terms: ` ${a},\n${b} ` })));
    const [created] = (await listSynonymGroups()).filter(({ terms }) => terms.includes(a));
    expect(created.terms).toEqual([a, b]);

    // A stale or malformed token is refused, so a second tab can't undo a newer change.
    expect(await updateSynonymGroup({}, form({ id: created.id, updatedToken: "1", terms: `${a}, ${c}` }))).toEqual({
      error: "This synonym group changed or was removed. Reload the page before trying again.",
    });
    expect(await updateSynonymGroup({}, form({ id: "x", updatedToken: created.updatedToken, terms: `${a}, ${c}` })))
      .toMatchObject({ error: expect.stringContaining("changed or was removed") });
    expect(await updateSynonymGroup({}, form({ id: created.id, updatedToken: created.updatedToken, terms: "" })))
      .toEqual({ fieldErrors: { terms: "Enter at least 2 different terms, separated by commas." } });
    await redirected(updateSynonymGroup({}, form({ id: created.id, updatedToken: created.updatedToken, terms: `${a}, ${b}, ${c}` })));
    expect((await getSynonymGroup(created.id))?.terms).toEqual([a, b, c]);

    await redirected(deleteSynonymGroup({}, form({ id: created.id })));
    expect(await getSynonymGroup(created.id)).toBeNull();
    expect(await deleteSynonymGroup({}, form({ id: created.id }))).toEqual({ error: "This synonym group was already deleted. Reload the page." });

    const events = await queryRows<{ action: string; entityType: string; label: string; details: Record<string, unknown> }>(
      `SELECT action, entity_type AS "entityType", entity_label AS label, details FROM audit_events
       WHERE entity_id = $1 AND entity_type = 'synonym' ORDER BY id`,
      [created.id],
    );
    expect(events).toEqual([
      { action: "synonym.created", entityType: "synonym", label: `${a}, ${b}`, details: { terms: [a, b] } },
      {
        action: "synonym.updated", entityType: "synonym", label: `${a}, ${b}, ${c}`,
        details: { changed: ["terms"], terms: { from: [a, b], to: [a, b, c] } },
      },
      { action: "synonym.deleted", entityType: "synonym", label: `${a}, ${b}, ${c}`, details: { terms: [a, b, c] } },
    ]);
  });

  it("wait for an import that is changing them instead of deadlocking with it", async () => {
    await signInAs("admin");
    const [a, b, c] = [word(), word(), word()];
    await redirected(createSynonymGroup({}, form({ terms: `${a}, ${b}` })));
    const [created] = (await listSynonymGroups()).filter(({ terms }) => terms.includes(a));

    // The import changed the group first, so the form is stale once the save gets its turn.
    expect(await saveDuringImport("search_synonym_groups", created.id, () => updateSynonymGroup({}, form({
      id: created.id, updatedToken: created.updatedToken, terms: `${a}, ${b}, ${c}`,
    })))).toEqual({ error: "This synonym group changed or was removed. Reload the page before trying again." });
    expect((await getSynonymGroup(created.id))?.terms).toEqual([a, b]);
  }, 15_000);

  it("link from the Activity page to a group that still exists", async () => {
    await signInAs("admin");
    const [a, b] = [word(), word()];
    await redirected(createSynonymGroup({}, form({ terms: `${a}, ${b}` })));
    const [group] = (await listSynonymGroups()).filter(({ terms }) => terms.includes(a));
    const { events } = await listActivity(parseActivityFilters({ action: "synonym.created" }));
    expect(events.find(({ entityId }) => entityId === group.id)?.href).toBe(`/admin/search-synonyms/${group.id}`);
    await queryRows("DELETE FROM search_synonym_groups WHERE id = $1", [group.id]);
  });

  it("are capped at 200 groups", async () => {
    await signInAs("admin");
    const [{ count }] = await queryRows<{ count: number }>("SELECT count(*)::integer AS count FROM search_synonym_groups");
    const filler = await queryRows<{ id: string }>(
      `INSERT INTO search_synonym_groups (terms)
       SELECT ARRAY['filler' || n, 'padding' || n] FROM generate_series(1, $1::integer) AS n RETURNING id::text`,
      [200 - count],
    );
    try {
      expect(await createSynonymGroup({}, form({ terms: `${word()}, ${word()}` }))).toEqual({
        error: "There are already 200 synonym groups. Delete or merge some before adding another.",
      });
    } finally {
      await queryRows("DELETE FROM search_synonym_groups WHERE id = ANY($1::bigint[])", [filler.map(({ id }) => id)]);
    }
  });

  it("can't be stored with fewer than 2 or more than 10 terms", async () => {
    await expect(queryRows("INSERT INTO search_synonym_groups (terms) VALUES (ARRAY['solo'])"))
      .rejects.toThrow(/search_synonym_groups_terms_check/);
    await expect(queryRows(
      "INSERT INTO search_synonym_groups (terms) SELECT array_agg('t' || n) FROM generate_series(1, 11) AS n",
    )).rejects.toThrow(/search_synonym_groups_terms_check/);
  });

  it("can't be changed by editors", async () => {
    await signInAs("editor");
    expect(await createSynonymGroup({}, form({ terms: "wifi, wlan" }))).toEqual({ error: "Only administrators can manage search synonyms." });
    await expect(listSynonymGroups()).rejects.toThrow("redirect /admin");
  });
});
