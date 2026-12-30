// Export and import of the site-wide content: search synonym groups and getting started groups.
import { randomUUID } from "node:crypto";
import { Client, type Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { exportContentTransfer } from "@/lib/admin/content-transfer-export";
import { parseContentTransfer, type ValidatedTransfer } from "@/lib/admin/content-transfer-format";
import { planContentTransfer } from "@/lib/admin/content-transfer-import";
import type { ContentTransfer, TransferMode } from "@/lib/admin/content-transfer-types";
import { queryRows } from "@/lib/postgres";
import { GETTING_STARTED_GROUPS_MAX } from "@/lib/getting-started";
import { SYNONYM_GROUPS_MAX } from "@/lib/search-synonyms";
import { applySqlFiles, createDatabase, dropDatabase, migrationFiles, schemaFile, seedFile, testDatabaseAdminUrl } from "./database";
import { createArticle, createEditor, uniqueSlug } from "./fixtures";

const digest = "0".repeat(64);

/** A synonym term no other test uses. */
const term = (word: string) => `${word} ${randomUUID().slice(0, 8)}`;

function transfer(fields: Record<string, unknown>): ValidatedTransfer {
  const parsed = parseContentTransfer(JSON.stringify({ format: "unewhaven-kb", version: 1, topics: [], articles: [], ...fields }));
  if ("issues" in parsed) throw new Error(parsed.issues.join("\n"));
  return parsed.data;
}

/** Preview, then apply with the preview's token, as the admin import page does. */
async function importContent(data: ValidatedTransfer, actorId: string, mode: TransferMode = "update") {
  const preview = await planContentTransfer(data, mode, actorId, digest);
  if (!("token" in preview) || !preview.token) throw new Error(`Preview failed: ${JSON.stringify(preview)}`);
  return planContentTransfer(data, mode, actorId, digest, preview.token);
}

async function exportAll(actorId: string): Promise<ContentTransfer> {
  const result = await exportContentTransfer("all", undefined, actorId);
  if ("error" in result) throw new Error(result.error);
  return JSON.parse(result.json);
}

async function addSynonymGroup(terms: string[]) {
  const [{ id }] = await queryRows<{ id: string }>("INSERT INTO search_synonym_groups (terms) VALUES ($1) RETURNING id::text", [terms]);
  return id;
}

async function synonymGroup(id: string) {
  const [group] = await queryRows<{ terms: string[]; updatedBy: string | null }>(
    'SELECT terms, updated_by::text AS "updatedBy" FROM search_synonym_groups WHERE id = $1', [id],
  );
  return group;
}

type GroupFields = { slug?: string; title?: string; externalUrl?: string | null; published?: boolean; guides?: string[] };

async function addGettingStartedGroup({ slug = uniqueSlug("group"), title = "Group", externalUrl = null, published = false, guides = [] }: GroupFields = {}) {
  const [{ id }] = await queryRows<{ id: string }>(
    `INSERT INTO getting_started_groups (slug, title, external_url, published, position)
     SELECT $1, $2, $3, $4, COALESCE(max(position), 0) + 1 FROM getting_started_groups RETURNING id::text`,
    [slug, title, externalUrl, published],
  );
  await queryRows(
    `INSERT INTO getting_started_items (group_id, article_slug, position)
     SELECT $1, guide.slug, guide.n FROM unnest($2::text[]) WITH ORDINALITY AS guide(slug, n)`,
    [id, guides],
  );
  return slug;
}

async function gettingStartedGroup(slug: string) {
  const [group] = await queryRows<{
    title: string; intro: string; externalUrl: string | null; published: boolean; position: number; guideSlugs: string[];
    createdBy: string | null; updatedBy: string | null;
  }>(
    `SELECT g.title, g.intro, g.external_url AS "externalUrl", g.published, g.position,
            ARRAY(SELECT i.article_slug FROM getting_started_items i WHERE i.group_id = g.id ORDER BY i.position) AS "guideSlugs",
            g.created_by::text AS "createdBy", g.updated_by::text AS "updatedBy"
     FROM getting_started_groups g WHERE g.slug = $1`,
    [slug],
  );
  return group;
}

async function trash(slug: string) {
  await queryRows("UPDATE articles SET published = false, deleted_at = now(), was_published = true WHERE slug = $1", [slug]);
}

// The groups belong to the whole site, and other test files list and count them, so each test
// removes the ones it added.
let lastIds: { synonym: string; group: string };
beforeEach(async () => {
  [lastIds] = await queryRows<{ synonym: string; group: string }>(
    `SELECT (SELECT COALESCE(max(id), 0) FROM search_synonym_groups)::text AS synonym,
            (SELECT COALESCE(max(id), 0) FROM getting_started_groups)::text AS group`,
  );
});
afterEach(async () => {
  await queryRows("DELETE FROM search_synonym_groups WHERE id > $1", [lastIds.synonym]);
  await queryRows("DELETE FROM getting_started_groups WHERE id > $1", [lastIds.group]);
});

/** Runs `run` with the app's pool pointed at another database, then puts the test database's back. */
type PoolHolder = typeof globalThis & { knowledgeBasePool?: Pool };

async function usingDatabase<Result>(url: string, run: () => Promise<Result>) {
  const pool = (globalThis as PoolHolder).knowledgeBasePool;
  const previousUrl = process.env.DATABASE_URL;
  delete (globalThis as PoolHolder).knowledgeBasePool;
  process.env.DATABASE_URL = url;
  try {
    return await run();
  } finally {
    // The pool lib/postgres.ts opened for `url` while `run` ran.
    const opened: Pool | undefined = (globalThis as PoolHolder).knowledgeBasePool;
    await opened?.end();
    (globalThis as PoolHolder).knowledgeBasePool = pool;
    process.env.DATABASE_URL = previousUrl;
  }
}

/**
 * Runs `run` against a new database set up from `files`, dropped afterwards. All-content exports
 * run in one, since other test files leave images whose files their own image directories took
 * with them.
 */
async function withDatabase<Result>(files: string[], run: () => Promise<Result>) {
  const adminUrl = testDatabaseAdminUrl();
  const database = await createDatabase(adminUrl);
  try {
    await applySqlFiles(database.url, files);
    return await usingDatabase(database.url, run);
  } finally {
    await dropDatabase(adminUrl, database.name);
  }
}

describe("exporting synonym and getting started groups", () => {
  it("adds them to an export of all content only, leaving out guides in the trash, and counts them", () => withDatabase([schemaFile, ...migrationFiles], async () => {
    const actor = await createEditor("Exporter", "admin");
    const terms = [term("laptop"), term("notebook")];
    await addSynonymGroup(terms);
    const [kept, trashed, last] = [await createArticle(), await createArticle(), await createArticle()];
    await trash(trashed.slug);
    const page = await addGettingStartedGroup({ title: "Faculty", published: true, guides: [kept.slug, trashed.slug, last.slug] });
    const link = await addGettingStartedGroup({ title: "Visitors", externalUrl: "https://example.edu/visit" });

    const file = await exportAll(actor);
    expect(file.synonymGroups).toContainEqual({ terms });
    const groups = file.gettingStartedGroups!.filter(({ slug }) => slug === page || slug === link);
    expect(groups).toEqual([
      { slug: page, title: "Faculty", intro: "", externalUrl: null, published: true, guideSlugs: [kept.slug, last.slug] },
      { slug: link, title: "Visitors", intro: "", externalUrl: "https://example.edu/visit", published: false, guideSlugs: [] },
    ]);
    const [event] = await queryRows<{ details: Record<string, unknown> }>(
      "SELECT details FROM audit_events WHERE actor_id = $1 AND action = 'content.exported' ORDER BY id DESC LIMIT 1", [actor],
    );
    expect(event.details).toMatchObject({
      scope: "all", synonymGroups: file.synonymGroups!.length, gettingStartedGroups: file.gettingStartedGroups!.length,
    });

    for (const scope of ["topics", "topic"] as const) {
      const partial = await exportContentTransfer(scope, kept.topicSlug, actor);
      if ("error" in partial) throw new Error(partial.error);
      expect(Object.keys(JSON.parse(partial.json))).not.toContain("synonymGroups");
      expect(Object.keys(JSON.parse(partial.json))).not.toContain("gettingStartedGroups");
    }
  }));

  it("lists a group the site has twice once, so the file imports, back into the site too", () => withDatabase([schemaFile, ...migrationFiles], async () => {
    const actor = await createEditor("Exporter", "admin");
    const [printer, printing, toner] = ["printer", "printing", "toner"].map(term);
    // The Search synonyms form doesn't stop a second group with the same terms, in any order.
    await addSynonymGroup([printer, printing]);
    await addSynonymGroup([printer, toner]);
    await addSynonymGroup([printing, printer]);
    await addSynonymGroup([printer, printing]);

    const file = await exportAll(actor);
    expect(file.synonymGroups!.filter(({ terms }) => terms.includes(printer))).toEqual([{ terms: [printer, printing] }, { terms: [printer, toner] }]);
    const parsed = parseContentTransfer(JSON.stringify(file));
    if ("issues" in parsed) throw new Error(parsed.issues.join("\n"));
    for (const mode of ["update", "skip"] as const) {
      expect(await importContent(parsed.data, actor, mode)).toMatchObject({
        summary: { synonymGroups: { created: 0, updated: 0, skipped: file.synonymGroups!.length } },
      });
    }
  }));
});

describe("importing synonym groups", () => {
  it("adds new groups, matches one sharing a term, and replaces its terms only in Update mode", async () => {
    const actor = await createEditor("Importer", "admin");
    const [x, y, z, p, q] = ["x", "y", "z", "p", "q"].map(term);
    const changed = await addSynonymGroup([x, y]);
    const same = await addSynonymGroup([p, q]);
    const added = [term("new"), term("newer")];
    const data = transfer({ synonymGroups: [{ terms: [y, x, z] }, { terms: [p, q] }, { terms: added }] });

    expect(await planContentTransfer(data, "skip", actor, digest))
      .toMatchObject({ summary: { synonymGroups: { created: 1, updated: 0, skipped: 2 } } });
    expect(await importContent(data, actor))
      .toMatchObject({ summary: { synonymGroups: { created: 1, updated: 1, skipped: 1 } } });

    expect(await synonymGroup(changed)).toEqual({ terms: [y, x, z], updatedBy: actor });
    expect(await synonymGroup(same)).toEqual({ terms: [p, q], updatedBy: null });
    const [created] = await queryRows<{ createdBy: string }>(
      'SELECT created_by::text AS "createdBy" FROM search_synonym_groups WHERE terms = $1', [added],
    );
    expect(created).toEqual({ createdBy: actor });
    const [event] = await queryRows<{ details: Record<string, unknown> }>(
      "SELECT details FROM audit_events WHERE actor_id = $1 AND action = 'content.imported'", [actor],
    );
    expect(event.details).toMatchObject({ mode: "update", synonymGroups: { created: 1, updated: 1, skipped: 1 } });

    // Importing the same file again changes nothing.
    expect(await importContent(data, actor))
      .toMatchObject({ summary: { synonymGroups: { created: 0, updated: 0, skipped: 3 } } });
  });

  it("reports groups it can't match in Update mode, and skips them in Skip mode", async () => {
    const actor = await createEditor("Importer", "admin");
    const [a, b, c, d, e, f, g, h] = ["a", "b", "c", "d", "e", "f", "g", "h"].map(term);
    await addSynonymGroup([a, b]);
    await addSynonymGroup([c, d]);
    await addSynonymGroup([e, f]);
    const data = transfer({ synonymGroups: [{ terms: [a, c] }, { terms: [e, g] }, { terms: [f, h] }] });

    expect(await planContentTransfer(data, "update", actor, digest)).toEqual({
      error: "The file has references that cannot be imported.",
      issues: [
        `Synonym group 1 in the file, “${a}, ${c}”, shares terms with 2 groups here: “${a}, ${b}” and “${c}, ${d}”. `
          + "Merge them on Search synonyms, then import again.",
        `Synonym groups 2 and 3 in the file share terms with the same group here, “${e}, ${f}”, so the import can't tell which one it is. `
          + "Change that group on Search synonyms to match one of them, then import again.",
      ],
    });
    expect(await planContentTransfer(data, "skip", actor, digest))
      .toMatchObject({ summary: { synonymGroups: { created: 0, updated: 0, skipped: 3 } } });
  });

  it("re-imports a site's own groups that share terms with each other, in either mode", async () => {
    const actor = await createEditor("Importer", "admin");
    const [wifi, wireless, eduroam] = ["wifi", "wireless", "eduroam"].map(term);
    // The Search synonyms form allows groups that share a term.
    await addSynonymGroup([wifi, wireless]);
    await addSynonymGroup([eduroam, wifi]);
    const data = transfer({ synonymGroups: [{ terms: [wifi, wireless] }, { terms: [eduroam, wifi] }] });

    for (const mode of ["update", "skip"] as const) {
      expect(await importContent(data, actor, mode))
        .toMatchObject({ summary: { synonymGroups: { created: 0, updated: 0, skipped: 2 } } });
    }
  });

  it("adds a file's groups that share terms with each other, and finds them the next time", async () => {
    const actor = await createEditor("Importer", "admin");
    const [laptop, notebook, chromebook] = ["laptop", "notebook", "chromebook"].map(term);
    const data = transfer({ synonymGroups: [{ terms: [laptop, notebook] }, { terms: [notebook, chromebook] }] });

    expect(await importContent(data, actor)).toMatchObject({ summary: { synonymGroups: { created: 2, updated: 0, skipped: 0 } } });
    expect(await importContent(data, actor)).toMatchObject({ summary: { synonymGroups: { created: 0, updated: 0, skipped: 2 } } });
  });

  it("adds a group that shares terms only with a group the file already has, as when moving to a new stack", async () => {
    const actor = await createEditor("Importer", "admin");
    const [wifi, wiFi, wireless, wiFiSpaced, wlan, eduroam] = ["wifi", "wi-fi", "wireless", "wi fi", "wlan", "eduroam"].map(term);
    // Like the group a new stack's schema adds.
    const seeded = await addSynonymGroup([wifi, wiFi, wireless, wiFiSpaced]);
    const same = transfer({ synonymGroups: [{ terms: [wifi, wiFi, wireless, wiFiSpaced] }, { terms: [eduroam, wifi] }] });
    // The source site changed its copy of that group too.
    const changed = transfer({ synonymGroups: [{ terms: [wifi, wiFi, wireless, wiFiSpaced, wlan] }, { terms: [eduroam, wifi] }] });

    expect(await planContentTransfer(same, "update", actor, digest))
      .toMatchObject({ summary: { synonymGroups: { created: 1, updated: 0, skipped: 1 } } });
    expect(await planContentTransfer(changed, "skip", actor, digest))
      .toMatchObject({ summary: { synonymGroups: { created: 1, updated: 0, skipped: 1 } } });
    expect(await importContent(changed, actor))
      .toMatchObject({ summary: { synonymGroups: { created: 1, updated: 1, skipped: 0 } } });
    expect(await synonymGroup(seeded)).toEqual({ terms: [wifi, wiFi, wireless, wiFiSpaced, wlan], updatedBy: actor });
    const created = await queryRows<{ terms: string[] }>("SELECT terms FROM search_synonym_groups WHERE $1 = ANY(terms)", [eduroam]);
    expect(created).toEqual([{ terms: [eduroam, wifi] }]);
  });

  it("refuses a file that would pass the limit on groups", async () => {
    const actor = await createEditor("Importer", "admin");
    const [{ count }] = await queryRows<{ count: number }>("SELECT count(*)::integer AS count FROM search_synonym_groups");
    const synonymGroups = Array.from({ length: SYNONYM_GROUPS_MAX - count + 1 }, () => ({ terms: [term("one"), term("two")] }));

    expect(await planContentTransfer(transfer({ synonymGroups }), "skip", actor, digest)).toMatchObject({
      issues: [`The import would make ${SYNONYM_GROUPS_MAX + 1} synonym groups, and up to ${SYNONYM_GROUPS_MAX} are allowed. `
        + "Delete or merge some on Search synonyms, or remove some from the file, then import again."],
    });
    expect(await planContentTransfer(transfer({ synonymGroups: synonymGroups.slice(1) }), "skip", actor, digest))
      .toMatchObject({ summary: { synonymGroups: { created: SYNONYM_GROUPS_MAX - count } } });
  });
});

describe("importing getting started groups", () => {
  it("adds new groups after the ones here in the file's order, with guides from the file or here by an old URL", async () => {
    const actor = await createEditor("Importer", "admin");
    const renamed = await createArticle();
    const newSlug = uniqueSlug("renamed");
    await queryRows("UPDATE articles SET slug = $2 WHERE slug = $1", [renamed.slug, newSlug]);
    const fileArticle = uniqueSlug("article");
    const [page, link] = [uniqueSlug("page"), uniqueSlug("link")];
    const [{ last }] = await queryRows<{ last: number }>("SELECT COALESCE(max(position), 0) AS last FROM getting_started_groups");

    const result = await importContent(transfer({
      articles: [{ slug: fileArticle, title: "From the file", topicSlug: renamed.topicSlug, bodyText: "Body" }],
      gettingStartedGroups: [
        { slug: page, title: "New staff", intro: "Read these first.", published: true, guideSlugs: [fileArticle, renamed.slug, newSlug] },
        { slug: link, title: "Parents", externalUrl: "https://example.edu/parents", published: true },
      ],
    }), actor, "skip");
    expect(result).toMatchObject({ summary: { gettingStartedGroups: { created: 2, updated: 0, skipped: 0 } } });

    expect(await gettingStartedGroup(page)).toEqual({
      title: "New staff", intro: "Read these first.", externalUrl: null, published: true, position: last + 1,
      // The old URL and the new slug name the same guide, so it's listed once.
      guideSlugs: [fileArticle, newSlug], createdBy: actor, updatedBy: actor,
    });
    expect(await gettingStartedGroup(link)).toMatchObject({ externalUrl: "https://example.edu/parents", position: last + 2, guideSlugs: [] });
    const [event] = await queryRows<{ details: Record<string, unknown> }>(
      "SELECT details FROM audit_events WHERE actor_id = $1 AND action = 'content.imported'", [actor],
    );
    expect(event.details).toMatchObject({ mode: "skip", gettingStartedGroups: { created: 2, updated: 0, skipped: 0 } });
  });

  it("matches groups by slug: Skip keeps them, Update changes them in place, and a matching one is skipped", async () => {
    const actor = await createEditor("Importer", "admin");
    const [kept, trashed, other] = [await createArticle(), await createArticle(), await createArticle()];
    await trash(trashed.slug);
    const same = await addGettingStartedGroup({ title: "Same", published: true, guides: [kept.slug, trashed.slug] });
    const changed = await addGettingStartedGroup({ title: "Before", externalUrl: "https://example.edu/before" });
    const { position } = await gettingStartedGroup(changed);
    // As an export of this site has them: the guide in the trash is left out.
    const data = (sameGuides: string[]) => transfer({
      gettingStartedGroups: [
        { slug: same, title: "Same", published: true, guideSlugs: sameGuides },
        { slug: changed, title: "After", intro: "Now a page.", guideSlugs: [kept.slug, other.slug] },
      ],
    });

    expect(await planContentTransfer(data([kept.slug]), "skip", actor, digest))
      .toMatchObject({ summary: { gettingStartedGroups: { created: 0, updated: 0, skipped: 2 } } });
    expect(await importContent(data([kept.slug]), actor))
      .toMatchObject({ summary: { gettingStartedGroups: { created: 0, updated: 1, skipped: 1 } } });
    expect(await gettingStartedGroup(same)).toMatchObject({ guideSlugs: [kept.slug, trashed.slug], updatedBy: null });
    expect(await gettingStartedGroup(changed)).toMatchObject({
      title: "After", intro: "Now a page.", externalUrl: null, published: false, position, guideSlugs: [kept.slug, other.slug], updatedBy: actor,
    });

    // A changed group's guides are the file's, so the one in the trash goes.
    expect(await importContent(data([other.slug]), actor))
      .toMatchObject({ summary: { gettingStartedGroups: { created: 0, updated: 1, skipped: 1 } } });
    expect(await gettingStartedGroup(same)).toMatchObject({ guideSlugs: [other.slug], updatedBy: actor });
  });

  it("reports a guide that is neither in the file nor here, and a file that would pass the limit on groups", async () => {
    const actor = await createEditor("Importer", "admin");
    const slug = uniqueSlug("page");
    const missing = uniqueSlug("missing");
    expect(await planContentTransfer(transfer({ gettingStartedGroups: [{ slug, title: "Page", guideSlugs: [missing] }] }), "skip", actor, digest))
      .toEqual({
        error: "The file has references that cannot be imported.",
        issues: [`Getting started group “${slug}” refers to missing guide “${missing}”.`],
      });

    const [{ count }] = await queryRows<{ count: number }>("SELECT count(*)::integer AS count FROM getting_started_groups");
    const gettingStartedGroups = Array.from({ length: GETTING_STARTED_GROUPS_MAX - count + 1 }, () => ({ slug: uniqueSlug("group"), title: "Group" }));
    expect(await planContentTransfer(transfer({ gettingStartedGroups }), "skip", actor, digest)).toMatchObject({
      issues: [`The import would make ${GETTING_STARTED_GROUPS_MAX + 1} getting started groups, and up to ${GETTING_STARTED_GROUPS_MAX} are allowed. `
        + "Delete some on Getting started, or remove some from the file, then import again."],
    });
  });

  it("refuses to apply when a synonym or getting started group changed after the preview", async () => {
    const actor = await createEditor("Importer", "admin");
    const guide = await createArticle();
    const synonym = await addSynonymGroup([term("one"), term("two")]);
    const group = await addGettingStartedGroup({ title: "Group" });
    const data = transfer({
      synonymGroups: [{ terms: [term("three"), term("four")] }],
      gettingStartedGroups: [{ slug: uniqueSlug("group"), title: "New" }],
    });

    for (const change of [
      () => queryRows("UPDATE search_synonym_groups SET terms = terms || $2::text WHERE id = $1", [synonym, term("five")]),
      () => queryRows(
        "INSERT INTO getting_started_items (group_id, article_slug, position) SELECT id, $2, 1 FROM getting_started_groups WHERE slug = $1",
        [group, guide.slug],
      ),
    ]) {
      const preview = await planContentTransfer(data, "update", actor, digest);
      if (!("token" in preview) || !preview.token) throw new Error("Preview failed");
      await change();
      expect(await planContentTransfer(data, "update", actor, digest, preview.token))
        .toEqual({ error: "The file, import mode, or matching database records changed. Preview the file again." });
    }
  });

  it("says the database is busy when PostgreSQL ends the import to break a deadlock", async () => {
    const actor = await createEditor("Importer", "admin");
    const [x, y, z] = ["x", "y", "z"].map(term);
    const id = await addSynonymGroup([x, y]);
    const data = transfer({ synonymGroups: [{ terms: [x, y, z] }] });
    const preview = await planContentTransfer(data, "update", actor, digest);
    if (!("token" in preview) || !preview.token) throw new Error(`Preview failed: ${JSON.stringify(preview)}`);

    // A save that locked the group's row, then needs the table the import holds to change it.
    const saver = new Client({ connectionString: process.env.DATABASE_URL });
    await saver.connect();
    try {
      await saver.query("BEGIN");
      // So the import, not this save, is the one PostgreSQL ends.
      await saver.query("SET LOCAL deadlock_timeout = '10s'");
      await saver.query("SELECT 1 FROM search_synonym_groups WHERE id = $1 FOR UPDATE", [id]);
      const importing = planContentTransfer(data, "update", actor, digest, preview.token);
      for (const deadline = Date.now() + 5_000; ;) {
        const { rows: [{ waiting }] } = await saver.query<{ waiting: number }>(
          "SELECT count(*)::integer AS waiting FROM pg_locks WHERE NOT granted AND pid <> pg_backend_pid()",
        );
        if (waiting) break;
        if (Date.now() > deadline) throw new Error("The import never waited for the row.");
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      const saving = saver.query("UPDATE search_synonym_groups SET updated_at = statement_timestamp() WHERE id = $1", [id]);
      expect(await importing).toEqual({ error: "The database is busy. Try importing again." });
      await saving;
    } finally {
      await saver.query("ROLLBACK").catch(() => {});
      await saver.end();
    }
    expect(await synonymGroup(id)).toEqual({ terms: [x, y], updatedBy: null });
  }, 15_000);

  it("applies a file without groups after a synonym or getting started group changed", async () => {
    const actor = await createEditor("Importer", "admin");
    const synonym = await addSynonymGroup([term("one"), term("two")]);
    const group = await addGettingStartedGroup({ title: "Group" });
    const topic = uniqueSlug("topic");
    const data = transfer({ topics: [{ slug: topic, title: "Topic" }] });

    const preview = await planContentTransfer(data, "update", actor, digest);
    if (!("token" in preview) || !preview.token) throw new Error(`Preview failed: ${JSON.stringify(preview)}`);
    await queryRows("UPDATE search_synonym_groups SET terms = terms || $2::text WHERE id = $1", [synonym, term("three")]);
    await queryRows("UPDATE getting_started_groups SET title = 'Renamed' WHERE slug = $1", [group]);
    expect(await planContentTransfer(data, "update", actor, digest, preview.token))
      .toMatchObject({ summary: { topics: { created: 1 }, synonymGroups: { created: 0, updated: 0, skipped: 0 } } });
    await queryRows("DELETE FROM topics WHERE slug = $1", [topic]);
  });
});

describe("a round trip", () => {
  it("exports a site, imports it into an empty one, and exports the same file from there", async () => {
    const exported = await withDatabase([schemaFile, ...migrationFiles, seedFile], async () => {
      const actor = await createEditor("Source admin", "admin");
      const [first, second, third] = [await createArticle(), await createArticle({ published: false }), await createArticle()];
      const renamed = uniqueSlug("renamed");
      await queryRows("UPDATE articles SET slug = $2 WHERE slug = $1", [third.slug, renamed]);
      await addSynonymGroup(["vpn", "remote access", "globalprotect"]);
      await addGettingStartedGroup({ slug: "faculty-and-staff", title: "Faculty and staff", published: true, guides: [second.slug, first.slug, renamed] });
      await queryRows("UPDATE getting_started_groups SET intro = $2 WHERE slug = $1", ["faculty-and-staff", "First line.\n\nSecond paragraph."]);
      await addGettingStartedGroup({ slug: "visitors", title: "Visitors", externalUrl: "https://example.edu/visit" });
      // Moved below the others, as Move down does.
      await queryRows("UPDATE getting_started_groups SET position = 10 WHERE slug = 'students'");
      return exportContentTransfer("all", undefined, actor);
    });
    if ("error" in exported) throw new Error(exported.error);

    const reexported = await withDatabase([schemaFile, ...migrationFiles], async () => {
      // Empty: the schema's own synonym groups and Students link go too.
      await queryRows("DELETE FROM search_synonym_groups");
      await queryRows("DELETE FROM getting_started_groups");
      const actor = await createEditor("Target admin", "admin");
      const parsed = parseContentTransfer(exported.json);
      if ("issues" in parsed) throw new Error(parsed.issues.join("\n"));
      expect(await importContent(parsed.data, actor, "skip")).toMatchObject({
        summary: { synonymGroups: { created: 3, updated: 0, skipped: 0 }, gettingStartedGroups: { created: 3, updated: 0, skipped: 0 } },
      });
      return exportContentTransfer("all", undefined, actor);
    });
    if ("error" in reexported) throw new Error(reexported.error);

    const file: ContentTransfer = JSON.parse(exported.json);
    expect(file.articles.length).toBeGreaterThan(3);
    expect(file.synonymGroups).toHaveLength(3);
    expect(file.gettingStartedGroups!.map(({ slug }) => slug)).toEqual(["faculty-and-staff", "visitors", "students"]);
    expect(file.redirects!.length).toBeGreaterThan(0);
    expect(JSON.parse(reexported.json)).toEqual(file);
  });
});
