import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAdminSession } from "@/lib/admin/auth";
import {
  listArticleViews,
  recordArticleView,
  resetArticleViewCaps,
  VIEW_RETENTION_DAYS,
  VIEWS_PER_ADDRESS_PER_ARTICLE,
} from "@/lib/data/article-views";
import { siteDay } from "@/lib/date-format";
import { queryRows } from "@/lib/postgres";
import { createArticle, uniqueSlug } from "./fixtures";

vi.mock("@/lib/admin/auth", () => ({ getAdminSession: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((location: string) => {
    throw new Error(`redirect ${location}`);
  }),
}));

// One fixed moment, so the app's Connecticut day is known: 3:30 AM UTC on Dec 25 is Dec 24 there.
const now = new Date("2026-12-25T03:30:00Z");
const day = siteDay(now);

async function viewsOn(slug: string, on = day) {
  const [row] = await queryRows<{ views: number }>(
    "SELECT views FROM article_view_daily WHERE article_slug = $1 AND day = $2::date",
    [slug, on],
  );
  return row?.views;
}

function client(index: number) {
  return `198.51.100.${index}`;
}

beforeEach(() => {
  resetArticleViewCaps();
  vi.mocked(getAdminSession).mockResolvedValue({ id: "sam", displayName: "Sam", email: null, role: "student_worker" });
});

describe("recordArticleView", () => {
  it("adds views to one row per article per Connecticut day", async () => {
    expect(day).toBe("2026-12-24");
    const { slug } = await createArticle();
    for (let index = 1; index <= 3; index += 1) expect(await recordArticleView(slug, client(index), now)).toBe("recorded");
    expect(await recordArticleView(slug, client(1), now)).toBe("recorded");
    expect(await viewsOn(slug)).toBe(4);
    const [{ count }] = await queryRows<{ count: number }>(
      "SELECT count(*)::integer AS count FROM article_view_daily WHERE article_slug = $1",
      [slug],
    );
    expect(count).toBe(1);
  });

  it("stores nothing that identifies the reader", async () => {
    const { slug } = await createArticle();
    await recordArticleView(slug, client(9), now);
    const columns = await queryRows<{ column_name: string }>(
      "SELECT column_name FROM information_schema.columns WHERE table_name = 'article_view_daily' ORDER BY ordinal_position",
    );
    expect(columns.map(({ column_name }) => column_name)).toEqual(["article_slug", "day", "views"]);
    const rows = await queryRows("SELECT * FROM article_view_daily WHERE article_slug = $1", [slug]);
    expect(JSON.stringify(rows)).not.toContain(client(9));
  });

  it("counts one address up to its cap per article per day", async () => {
    const { slug } = await createArticle();
    for (let index = 0; index < VIEWS_PER_ADDRESS_PER_ARTICLE; index += 1) await recordArticleView(slug, client(1), now);
    expect(await recordArticleView(slug, client(1), now)).toBe("limited");
    expect(await recordArticleView(slug, client(2), now)).toBe("recorded");
    expect(await viewsOn(slug)).toBe(VIEWS_PER_ADDRESS_PER_ARTICLE + 1);
  });

  it("refuses unknown, unpublished and trashed articles", async () => {
    const { slug: draft } = await createArticle({ published: false });
    const { slug: trashed } = await createArticle();
    await queryRows(
      "UPDATE articles SET published = false, deleted_at = statement_timestamp(), was_published = true WHERE slug = $1",
      [trashed],
    );
    expect(await recordArticleView(uniqueSlug("missing"), client(1), now)).toBe("not-found");
    expect(await recordArticleView(draft, client(1), now)).toBe("not-found");
    expect(await recordArticleView(trashed, client(1), now)).toBe("not-found");
    expect(await viewsOn(draft)).toBeUndefined();
    expect(await viewsOn(trashed)).toBeUndefined();
  });

  it(`deletes counts older than ${VIEW_RETENTION_DAYS} days with the day's first view`, async () => {
    const { slug } = await createArticle();
    await queryRows(
      `INSERT INTO article_view_daily (article_slug, day, views) VALUES
         ($1, $2::date - ${VIEW_RETENTION_DAYS}, 5), ($1, $2::date - ${VIEW_RETENTION_DAYS - 1}, 7)`,
      [slug, day],
    );
    await recordArticleView(slug, client(1), now);
    const rows = await queryRows<{ age: number; views: number }>(
      "SELECT ($2::date - day)::integer AS age, views FROM article_view_daily WHERE article_slug = $1 ORDER BY day",
      [slug, day],
    );
    expect(rows).toEqual([{ age: VIEW_RETENTION_DAYS - 1, views: 7 }, { age: 0, views: 1 }]);
  });

  it("keeps the counts when the article is renamed, and deletes them with the article", async () => {
    const { slug } = await createArticle();
    await recordArticleView(slug, client(1), now);
    const renamed = uniqueSlug("renamed");
    await queryRows("UPDATE articles SET slug = $2 WHERE slug = $1", [slug, renamed]);
    expect(await viewsOn(renamed)).toBe(1);
    await queryRows("DELETE FROM articles WHERE slug = $1", [renamed]);
    expect(await viewsOn(renamed)).toBeUndefined();
  });

  it("rejects negative counts", async () => {
    const { slug } = await createArticle();
    await expect(queryRows(
      "INSERT INTO article_view_daily (article_slug, day, views) VALUES ($1, $2::date, -1)",
      [slug, day],
    )).rejects.toThrow(/check constraint/);
  });
});

describe("listArticleViews", () => {
  beforeEach(async () => {
    await queryRows("TRUNCATE article_view_daily");
  });

  it("sums the last 30 and 7 Connecticut days per article, and deletes counts past retention", async () => {
    const { slug: busy } = await createArticle();
    const { slug: old } = await createArticle();
    await queryRows(
      `INSERT INTO article_view_daily (article_slug, day, views) VALUES
         ($1, $3::date, 4), ($1, $3::date - 6, 3), ($1, $3::date - 7, 20), ($1, $3::date - 29, 100), ($1, $3::date - 30, 1000),
         ($1, $3::date + 1, 9999),
         ($2, $3::date - ${VIEW_RETENTION_DAYS}, 50)`,
      [busy, old, day],
    );
    const views = await listArticleViews(now);
    expect(views.get(busy)).toEqual({ total: 127, recent: 7 });
    expect(views.has(old)).toBe(false);
    const [{ count }] = await queryRows<{ count: number }>(
      "SELECT count(*)::integer AS count FROM article_view_daily WHERE article_slug = $1",
      [old],
    );
    expect(count).toBe(0);
  });

  it("is only for signed-in admin roles", async () => {
    vi.mocked(getAdminSession).mockResolvedValue(null);
    await expect(listArticleViews(now)).rejects.toThrow("redirect /admin");
  });
});
