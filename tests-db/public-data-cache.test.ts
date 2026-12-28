import { beforeEach, describe, expect, it, vi } from "vitest";
import { getArticle } from "@/lib/data/articles";
import { searchArticles } from "@/lib/data/search";
import { getTopic } from "@/lib/data/topics";
import { queryRows } from "@/lib/postgres";
import { createArticle, createTopic, uniqueSlug } from "./fixtures";

// Outside Next.js "use cache" does nothing, so record what each function asks the cache to keep.
const { cacheLife, cacheTag } = vi.hoisted(() => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("next/cache", () => ({ cacheLife, cacheTag }));

beforeEach(() => {
  cacheLife.mockClear();
  cacheTag.mockClear();
});

/** In production Next.js does not store an entry whose expire is 0. */
const notCached = { revalidate: 0, expire: 0 };

describe("getArticle", () => {
  it("caches a published article for days, tagged for updates", async () => {
    const { slug } = await createArticle({ published: true });
    expect(await getArticle(slug)).toMatchObject({ slug, published: true });
    expect(cacheLife.mock.calls).toEqual([["days"]]);
    expect(cacheTag).toHaveBeenCalledWith("articles", `article:${slug}`);
  });

  it("returns when the article was first published, for its structured data, or null when unknown", async () => {
    const { slug } = await createArticle({ published: true });
    expect(await getArticle(slug)).toMatchObject({ publishedAt: null });
    const [{ publishedAt }] = await queryRows<{ publishedAt: Date }>(
      `UPDATE articles SET published_at = updated - interval '1 day' WHERE slug = $1 RETURNING published_at AS "publishedAt"`,
      [slug],
    );
    expect((await getArticle(slug))?.publishedAt).toEqual(publishedAt);
  });

  it("caches an old slug's article like the current one", async () => {
    const { slug } = await createArticle({ published: true });
    const renamed = uniqueSlug("renamed");
    await queryRows("UPDATE articles SET slug = $2 WHERE slug = $1", [slug, renamed]);
    expect(await getArticle(slug)).toMatchObject({ slug: renamed });
    expect(cacheLife.mock.calls).toEqual([["days"]]);
  });

  it("does not cache a missing, unpublished or invalid slug", async () => {
    const { slug: draft } = await createArticle({ published: false });
    for (const slug of [uniqueSlug("missing"), draft, "bad\0slug"]) {
      cacheLife.mockClear();
      cacheTag.mockClear();
      expect(await getArticle(slug), slug).toBeNull();
      expect(cacheLife.mock.calls, slug).toEqual([[notCached]]);
      expect(cacheTag, slug).not.toHaveBeenCalled();
    }
  });
});

describe("getTopic", () => {
  it("caches a topic for days, tagged for updates", async () => {
    const slug = await createTopic();
    expect(await getTopic(slug)).toMatchObject({ slug });
    expect(cacheLife.mock.calls).toEqual([["days"]]);
    expect(cacheTag).toHaveBeenCalledWith("topics", `topic:${slug}`);
  });

  it("does not cache a missing or invalid slug", async () => {
    for (const slug of [uniqueSlug("missing"), "bad\0slug"]) {
      cacheLife.mockClear();
      cacheTag.mockClear();
      expect(await getTopic(slug), slug).toBeNull();
      expect(cacheLife.mock.calls, slug).toEqual([[notCached]]);
      expect(cacheTag, slug).not.toHaveBeenCalled();
    }
  });
});

describe("searchArticles", () => {
  it("finds published articles without caching the query", async () => {
    const word = `zq${uniqueSlug("term").replace(/\W/g, "")}`;
    const { slug } = await createArticle({ title: `Configure ${word} access`, published: true });

    expect((await searchArticles(`  ${word}  `)).map((result) => result.slug)).toEqual([slug]);
    // Half-typed words match by prefix.
    expect((await searchArticles(word.slice(0, -2))).map((result) => result.slug)).toEqual([slug]);
    // Only the topic list and the synonym groups it reads are cached; the query itself never gets
    // an entry.
    expect(cacheLife.mock.calls.every(([profile]) => profile === "days" || profile === "hours")).toBe(true);
    expect(cacheTag.mock.calls.every((tags) => tags.length === 1 && (tags[0] === "topics" || tags[0] === "search-synonyms"))).toBe(true);

    // A change shows up in the next search, with no cache entry to refresh.
    await queryRows("UPDATE articles SET published = false WHERE slug = $1", [slug]);
    expect(await searchArticles(word)).toEqual([]);
  });
});
