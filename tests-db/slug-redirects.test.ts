import { NextRequest } from "next/server";
import { DatabaseError } from "pg";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { recordRevision } from "@/lib/admin/article-editorial";
import { queryRows, withTransaction } from "@/lib/postgres";
import { proxy } from "@/proxy";
import { whilePagePoolIsBusy } from "./busy-pool";
import { createArticle, createEditor, createTopic, snapshot, uniqueSlug } from "./fixtures";

function rename(from: string, to: string) {
  return queryRows("UPDATE articles SET slug = $2 WHERE slug = $1", [from, to]);
}

function redirectsTo(articleSlug: string) {
  return queryRows<{ oldSlug: string }>(
    'SELECT old_slug AS "oldSlug" FROM article_slug_redirects WHERE article_slug = $1',
    [articleSlug],
  ).then((rows) => rows.map(({ oldSlug }) => oldSlug).sort());
}

/** The error the app's isSlugConflict() turns into "already uses this slug". */
async function expectSlugConflict(statement: Promise<unknown>) {
  const error = await statement.then(() => null, (caught: unknown) => caught);
  expect(error).toBeInstanceOf(DatabaseError);
  expect(error).toMatchObject({ code: "23505", constraint: "article_slug_redirects_pkey" });
}

/**
 * When its lookup fails or takes over 400 ms, the proxy logs the error and lets the request
 * through. Fail on that log, so a pass-through result means the lookup ran and found the slug.
 */
async function visit(path: string) {
  const consoleError = vi.spyOn(console, "error");
  try {
    const response = await proxy(new NextRequest(new URL(path, "https://kb.newhaven.edu")));
    expect(consoleError.mock.calls, "the proxy's slug lookup failed").toEqual([]);
    return response;
  } finally {
    consoleError.mockRestore();
  }
}

describe("article slug redirects", () => {
  it("records a redirect when a published article is renamed", async () => {
    const { slug } = await createArticle({ published: true });
    const renamed = uniqueSlug("renamed");
    await rename(slug, renamed);
    expect(await redirectsTo(renamed)).toEqual([slug]);
  });

  it("records no redirect for a draft that was never published", async () => {
    const { slug } = await createArticle({ published: false });
    const renamed = uniqueSlug("renamed");
    await rename(slug, renamed);
    expect(await redirectsTo(renamed)).toEqual([]);
  });

  it("records a redirect for an unpublished article that was once published at that slug", async () => {
    const editor = await createEditor();
    const { slug, topicSlug } = await createArticle({ published: false });
    await withTransaction((client) => recordRevision(client, slug, snapshot(slug, topicSlug, "live"), "published", editor));
    const renamed = uniqueSlug("renamed");
    await rename(slug, renamed);
    expect(await redirectsTo(renamed)).toEqual([slug]);
  });

  it("follows later renames and lets an article move back to an old slug", async () => {
    const { slug: first } = await createArticle({ published: true });
    const second = uniqueSlug("second");
    const third = uniqueSlug("third");
    await rename(first, second);
    await rename(second, third);
    expect(await redirectsTo(third)).toEqual([first, second].sort());

    await rename(third, first);
    expect(await redirectsTo(first)).toEqual([second, third].sort());
    expect(await redirectsTo(third)).toEqual([]);
  });

  it("blocks a new article at a slug that is a live redirect", async () => {
    const { slug, topicSlug } = await createArticle({ published: true });
    await rename(slug, uniqueSlug("renamed"));
    await expectSlugConflict(createArticle({ slug, topicSlug }));
    expect(await queryRows("SELECT 1 FROM articles WHERE slug = $1", [slug])).toEqual([]);
  });

  it("blocks renaming another article to a live redirect", async () => {
    const { slug } = await createArticle({ published: true });
    await rename(slug, uniqueSlug("renamed"));
    const { slug: other } = await createArticle();
    await expectSlugConflict(rename(other, slug));
  });

  it("blocks a redirect at the slug of an existing article", async () => {
    const { slug: target } = await createArticle();
    const { slug: existing } = await createArticle();
    await expectSlugConflict(queryRows(
      "INSERT INTO article_slug_redirects (old_slug, article_slug) VALUES ($1, $2)", [existing, target],
    ));
  });

  it("removes an article's redirects when the article is deleted", async () => {
    const { slug } = await createArticle({ published: true });
    const renamed = uniqueSlug("renamed");
    await rename(slug, renamed);
    await queryRows("DELETE FROM articles WHERE slug = $1", [renamed]);
    expect(await queryRows("SELECT 1 FROM article_slug_redirects WHERE old_slug = $1", [slug])).toEqual([]);
    // The old slug is free again.
    await createArticle({ slug });
  });
});

describe("proxy slug lookup", () => {
  it("redirects an old slug permanently to the current one", async () => {
    const { slug } = await createArticle({ published: true });
    const second = uniqueSlug("second");
    const current = uniqueSlug("current");
    await rename(slug, second);
    await rename(second, current);

    for (const old of [slug, second]) {
      const response = await visit(`/articles/${old}?ref=test`);
      expect(response.status).toBe(308);
      expect(new URL(response.headers.get("location")!).pathname).toBe(`/articles/${current}`);
      expect(new URL(response.headers.get("location")!).search).toBe("?ref=test");
    }
  });

  it("lets a published article's current slug through", async () => {
    const { slug } = await createArticle({ published: true });
    const response = await visit(`/articles/${slug}`);
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("treats a draft, an old slug of a draft, and an unknown slug as not found", async () => {
    const { slug: draft } = await createArticle({ published: false });
    const { slug: unpublished } = await createArticle({ published: true });
    const renamed = uniqueSlug("renamed");
    await rename(unpublished, renamed);
    await queryRows("UPDATE articles SET published = false WHERE slug = $1", [renamed]);

    for (const slug of [draft, unpublished, renamed, uniqueSlug("missing")]) {
      const response = await visit(`/articles/${slug}`);
      expect(response.headers.get("x-middleware-rewrite"), slug).toMatch(/\/_kb-not-found$/);
    }
  });

  it("checks that topics exist", async () => {
    const topic = await createTopic();
    expect((await visit(`/topics/${topic}`)).headers.get("x-middleware-next")).toBe("1");
    expect((await visit(`/topics/${uniqueSlug("missing")}`)).headers.get("x-middleware-rewrite")).toMatch(/\/_kb-not-found$/);
  });

  it("lets only published getting started pages on this site through", async () => {
    const group = (slug: string, externalUrl: string | null, published: boolean) => queryRows(
      `INSERT INTO getting_started_groups (slug, title, external_url, published, position)
       SELECT $1, 'Placeholder group', $2, $3, COALESCE(max(position), 0) + 1 FROM getting_started_groups`,
      [slug, externalUrl, published],
    );
    const [page, unpublished, link] = [uniqueSlug("page"), uniqueSlug("unpublished"), uniqueSlug("link")];
    // The groups belong to the whole site, and other files count them.
    onTestFinished(async () => {
      await queryRows("DELETE FROM getting_started_groups WHERE slug = ANY($1)", [[page, unpublished, link]]);
    });
    await group(page, null, true);
    await group(unpublished, null, false);
    await group(link, "https://example.edu/", true);

    expect((await visit(`/getting-started/${page}`)).headers.get("x-middleware-next")).toBe("1");
    for (const slug of [unpublished, link, uniqueSlug("missing")]) {
      const response = await visit(`/getting-started/${slug}`);
      expect(response.headers.get("x-middleware-rewrite"), slug).toMatch(/\/_kb-not-found$/);
    }
  });

  it("does not wait behind page queries when the app's pool is busy", async () => {
    const { slug } = await createArticle({ published: true });
    const renamed = uniqueSlug("renamed");
    await rename(slug, renamed);
    const response = await whilePagePoolIsBusy(() => visit(`/articles/${slug}`));
    expect(response.status).toBe(308);
    expect(new URL(response.headers.get("location")!).pathname).toBe(`/articles/${renamed}`);
  });
});
