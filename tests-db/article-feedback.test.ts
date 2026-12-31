import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAdminSession } from "@/lib/admin/auth";
import {
  FEEDBACK_DAILY_CLIENTS_PER_ARTICLE,
  FEEDBACK_MIN_SAMPLE,
  FEEDBACK_PER_ADDRESS_PER_ARTICLE,
  listArticleFeedback,
  recordArticleFeedback,
  resetFeedbackSlots,
} from "@/lib/data/article-feedback";
import { siteDay } from "@/lib/date-format";
import { queryRows } from "@/lib/postgres";
import { createArticle, uniqueSlug } from "./fixtures";

vi.mock("@/lib/admin/auth", () => ({ getAdminSession: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((location: string) => {
    throw new Error(`redirect ${location}`);
  }),
}));

// The database's Connecticut day, which is the app's site day too outside the moment around
// midnight, so a test never depends on the machine's time zone.
const today = "(statement_timestamp() AT TIME ZONE 'America/New_York')::date";

type Counts = {
  helpful: number;
  not_helpful: number;
  outdated: number;
  steps_failed: number;
  hard_to_follow: number;
  not_what_i_needed: number;
  distinct_clients: number;
};

async function todaysCounts(slug: string) {
  const [row] = await queryRows<Counts>(
    `SELECT helpful, not_helpful, outdated, steps_failed, hard_to_follow, not_what_i_needed, distinct_clients
     FROM article_feedback_daily WHERE article_slug = $1 AND day = ${today}`,
    [slug],
  );
  return row;
}

const none: Counts = {
  helpful: 0, not_helpful: 0, outdated: 0, steps_failed: 0, hard_to_follow: 0, not_what_i_needed: 0, distinct_clients: 0,
};

function client(index: number) {
  return `198.51.100.${index}`;
}

beforeEach(() => {
  resetFeedbackSlots();
  vi.mocked(getAdminSession).mockResolvedValue({ id: "editor", displayName: "Editor", email: null, role: "editor" });
});

describe("recordArticleFeedback", () => {
  it("adds answers to one row per article per day, with the reason", async () => {
    const { slug } = await createArticle();
    expect(await recordArticleFeedback({ slug, helpful: true, reason: null }, client(1))).toBe("recorded");
    expect(await recordArticleFeedback({ slug, helpful: false, reason: "steps_failed" }, client(2))).toBe("recorded");
    expect(await recordArticleFeedback({ slug, helpful: false, reason: null }, client(3))).toBe("recorded");
    expect(await recordArticleFeedback({ slug, helpful: false, reason: "outdated" }, client(4))).toBe("recorded");

    expect(await todaysCounts(slug)).toEqual({ ...none, helpful: 1, not_helpful: 3, steps_failed: 1, outdated: 1, distinct_clients: 4 });
    const [{ count }] = await queryRows<{ count: number }>(
      "SELECT count(*)::integer AS count FROM article_feedback_daily WHERE article_slug = $1",
      [slug],
    );
    expect(count).toBe(1);
  });

  it("counts readers who share an address, up to the per-address cap for each article per day", async () => {
    const { slug } = await createArticle();
    const { slug: other } = await createArticle();
    for (let index = 0; index < FEEDBACK_PER_ADDRESS_PER_ARTICLE; index += 1) {
      expect(await recordArticleFeedback({ slug, helpful: index % 2 === 0, reason: null }, client(1))).toBe("recorded");
    }
    expect(await recordArticleFeedback({ slug, helpful: false, reason: null }, `10.0.0.1, ${client(1)}`)).toBe("limited");
    expect(await recordArticleFeedback({ slug, helpful: true, reason: null }, client(2))).toBe("recorded");
    expect(await recordArticleFeedback({ slug: other, helpful: true, reason: null }, client(1))).toBe("recorded");
    const half = FEEDBACK_PER_ADDRESS_PER_ARTICLE / 2;
    // Two readers: the address that answered ten times counts once.
    expect(await todaysCounts(slug)).toEqual({ ...none, helpful: half + 1, not_helpful: half, distinct_clients: 2 });
    expect(await todaysCounts(other)).toEqual({ ...none, helpful: 1, distinct_clients: 1 });
  });

  it("stores nothing that identifies the client", async () => {
    const { slug } = await createArticle();
    await recordArticleFeedback({ slug, helpful: true, reason: null }, client(9));
    const columns = await queryRows<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'article_feedback_daily' ORDER BY ordinal_position`,
    );
    expect(columns.map(({ column_name }) => column_name)).toEqual([
      "article_slug", "day", "helpful", "not_helpful", "outdated", "steps_failed", "hard_to_follow", "not_what_i_needed",
      "distinct_clients",
    ]);
    const [{ distinct_clients }] = await queryRows<{ distinct_clients: number }>(
      `SELECT distinct_clients FROM article_feedback_daily WHERE article_slug = $1`,
      [slug],
    );
    expect(distinct_clients).toBe(1);
  });

  it("refuses unknown and unpublished articles, and lets the client answer once it is published", async () => {
    const { slug: draft } = await createArticle({ published: false });
    expect(await recordArticleFeedback({ slug: uniqueSlug("missing"), helpful: true, reason: null }, client(1))).toBe("not-found");
    expect(await recordArticleFeedback({ slug: draft, helpful: true, reason: null }, client(1))).toBe("not-found");
    expect(await todaysCounts(draft)).toBeUndefined();

    await queryRows("UPDATE articles SET published = true WHERE slug = $1", [draft]);
    expect(await recordArticleFeedback({ slug: draft, helpful: true, reason: null }, client(1))).toBe("recorded");
  });

  it("stops counting new readers of an article for the day at the cap, but keeps counting those already in", async () => {
    const { slug } = await createArticle();
    await queryRows(
      `INSERT INTO article_feedback_daily (article_slug, day, helpful, not_helpful, distinct_clients)
       VALUES ($1, ${today}, $2 - 1, 0, $2 - 1)`,
      [slug, FEEDBACK_DAILY_CLIENTS_PER_ARTICLE],
    );
    expect(await recordArticleFeedback({ slug, helpful: false, reason: "outdated" }, client(1))).toBe("recorded");
    expect(await recordArticleFeedback({ slug, helpful: false, reason: "outdated" }, client(2))).toBe("limited");
    // The address refused as a reader stays refused for the day.
    expect(await recordArticleFeedback({ slug, helpful: false, reason: "outdated" }, client(2))).toBe("limited");
    // The last reader let in can still send the rest of its answers.
    expect(await recordArticleFeedback({ slug, helpful: true, reason: null }, client(1))).toBe("recorded");
    expect(await todaysCounts(slug)).toMatchObject({
      helpful: FEEDBACK_DAILY_CLIENTS_PER_ARTICLE,
      not_helpful: 1,
      outdated: 1,
      distinct_clients: FEEDBACK_DAILY_CLIENTS_PER_ARTICLE,
    });
  });

  it("deletes counts older than 400 days", async () => {
    const { slug } = await createArticle();
    await queryRows(
      `INSERT INTO article_feedback_daily (article_slug, day, helpful) VALUES
         ($1, ${today} - 400, 1), ($1, ${today} - 399, 2)`,
      [slug],
    );
    await recordArticleFeedback({ slug, helpful: true, reason: null }, client(1));
    const rows = await queryRows<{ age: number; helpful: number }>(
      `SELECT (${today} - day) AS age, helpful FROM article_feedback_daily WHERE article_slug = $1 ORDER BY day`,
      [slug],
    );
    expect(rows).toEqual([{ age: 399, helpful: 2 }, { age: 0, helpful: 1 }]);
  });

  it("counts the answer on the app's site day and keeps 400 days back from it, not from the database's day", async () => {
    const { slug } = await createArticle();
    // The app's clock says yesterday, as just before midnight when the database's has moved on.
    const yesterday = new Date(Date.now() - 86_400_000);
    await queryRows(
      `INSERT INTO article_feedback_daily (article_slug, day, helpful) VALUES
         ($1, $2::date - 400, 1), ($1, $2::date - 399, 2)`,
      [slug, siteDay(yesterday)],
    );
    expect(await recordArticleFeedback({ slug, helpful: true, reason: null }, client(1), yesterday)).toBe("recorded");
    const rows = await queryRows<{ age: number; helpful: number; distinct_clients: number }>(
      `SELECT ($2::date - day) AS age, helpful, distinct_clients FROM article_feedback_daily
       WHERE article_slug = $1 ORDER BY day`,
      [slug, siteDay(yesterday)],
    );
    expect(rows).toEqual([{ age: 399, helpful: 2, distinct_clients: 0 }, { age: 0, helpful: 1, distinct_clients: 1 }]);
    expect(await todaysCounts(slug)).toBeUndefined();
  });
});

describe("article_feedback_daily", () => {
  it("follows a renamed article and goes when it is deleted", async () => {
    const { slug } = await createArticle();
    await recordArticleFeedback({ slug, helpful: true, reason: null }, client(1));
    const renamed = uniqueSlug("renamed");
    await queryRows("UPDATE articles SET slug = $2 WHERE slug = $1", [slug, renamed]);
    expect(await todaysCounts(renamed)).toMatchObject({ helpful: 1 });

    await queryRows("DELETE FROM articles WHERE slug = $1", [renamed]);
    expect(await todaysCounts(renamed)).toBeUndefined();
  });

  it("rejects more readers than answers", async () => {
    const { slug } = await createArticle();
    await expect(queryRows(
      `INSERT INTO article_feedback_daily (article_slug, day, helpful, distinct_clients) VALUES ($1, ${today}, 1, 2)`,
      [slug],
    )).rejects.toThrow(/article_feedback_daily_clients_within_answers/);
    await expect(queryRows(
      `INSERT INTO article_feedback_daily (article_slug, day, distinct_clients) VALUES ($1, ${today}, -1)`,
      [slug],
    )).rejects.toThrow(/check constraint/);
  });

  it("rejects negative counts and more reasons than answers of No", async () => {
    const { slug } = await createArticle();
    await expect(queryRows(
      `INSERT INTO article_feedback_daily (article_slug, day, helpful) VALUES ($1, ${today}, -1)`,
      [slug],
    )).rejects.toThrow(/check constraint/);
    await expect(queryRows(
      `INSERT INTO article_feedback_daily (article_slug, day, not_helpful, outdated, steps_failed) VALUES ($1, ${today}, 1, 1, 1)`,
      [slug],
    )).rejects.toThrow(/article_feedback_daily_reasons_within_not_helpful/);
  });
});

describe("listArticleFeedback", () => {
  beforeEach(async () => {
    await queryRows("TRUNCATE article_feedback_daily");
  });

  it("sums the last 30 days per article and lists the least helpful with enough answers", async () => {
    const { slug: poor } = await createArticle({ title: "Poor article" });
    const { slug: good } = await createArticle({ title: "Good article" });
    const { slug: few } = await createArticle({ title: "Few answers", published: false });
    const { slug: oneAddress } = await createArticle({ title: "One address" });
    await queryRows(
      `INSERT INTO article_feedback_daily (article_slug, day, helpful, not_helpful, outdated, steps_failed, distinct_clients) VALUES
         ($1, ${today}, 1, 3, 2, 0, 3), ($1, ${today} - 29, 0, 2, 0, 1, 2), ($1, ${today} - 30, 50, 0, 0, 0, 50),
         ($2, ${today}, 9, 1, 0, 0, 10),
         ($3, ${today}, 0, 4, 0, 0, 4),
         ($4, ${today}, 0, $5, 0, 0, 1)`,
      [poor, good, few, oneAddress, FEEDBACK_PER_ADDRESS_PER_ARTICLE],
    );

    const { articles, leastHelpful } = await listArticleFeedback();
    expect(articles.map(({ slug, total, readers, helpfulPercent }) => ({ slug, total, readers, helpfulPercent }))).toEqual([
      { slug: good, total: 10, readers: 10, helpfulPercent: 90 },
      { slug: oneAddress, total: FEEDBACK_PER_ADDRESS_PER_ARTICLE, readers: 1, helpfulPercent: 0 },
      { slug: poor, total: 6, readers: 5, helpfulPercent: 17 },
      { slug: few, total: 4, readers: 4, helpfulPercent: 0 },
    ]);
    expect(articles[3].published).toBe(false);
    // Readers, not answers, decide who is listed: one address's ten Nos aren't enough.
    expect(FEEDBACK_MIN_SAMPLE).toBe(5);
    expect(leastHelpful.map(({ slug }) => slug)).toEqual([poor, good]);
    expect(leastHelpful[0]).toMatchObject({
      title: "Poor article",
      helpful: 1,
      notHelpful: 5,
      reasons: { outdated: 2, steps_failed: 1, hard_to_follow: 0, not_what_i_needed: 0 },
    });
  });

  it("is only for editors and administrators", async () => {
    vi.mocked(getAdminSession).mockResolvedValue(null);
    await expect(listArticleFeedback()).rejects.toThrow("redirect /admin");
  });
});
