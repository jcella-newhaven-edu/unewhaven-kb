import type { Pool } from "pg";
import { afterAll, describe, expect, it, vi } from "vitest";
import { readLockedArticle } from "@/lib/admin/article-editorial";
import { queryLookupRows, queryRows, withTransaction } from "@/lib/postgres";
import { closeLookupPool, whilePagePoolIsBusy } from "./busy-pool";
import { createArticle, createEditor, createTopic, uniqueSlug } from "./fixtures";

afterAll(closeLookupPool);

async function setting(name: string) {
  const [row] = await queryRows<Record<string, string>>(`SHOW ${name}`);
  return row[name];
}

describe("lib/postgres", () => {
  it("applies the pool's server-side time limits to app connections", async () => {
    expect(await setting("statement_timeout")).toBe("30s");
    expect(await setting("lock_timeout")).toBe("10s");
    expect(await setting("idle_in_transaction_session_timeout")).toBe("1min");
    expect(await setting("application_name")).toBe("unewhaven-kb");
  });

  it("keeps the limits inside transactions, where SET LOCAL can override them", async () => {
    const settings = await withTransaction(async (client) => {
      const read = async () => (await client.query<{ statement: string; lock: string }>(
        "SELECT current_setting('statement_timeout') AS statement, current_setting('lock_timeout') AS lock",
      )).rows[0];
      const before = await read();
      await client.query("SET LOCAL statement_timeout = '5min'");
      return { before, after: await read() };
    });
    expect(settings).toEqual({ before: { statement: "30s", lock: "10s" }, after: { statement: "5min", lock: "10s" } });
    // SET LOCAL ends with the transaction, so the pooled connection is back to its own limits.
    expect(await setting("statement_timeout")).toBe("30s");
  });

  it("rolls back a failed transaction and keeps the pool usable", async () => {
    const topic = uniqueSlug("rollback");
    await expect(withTransaction(async (client) => {
      await client.query("INSERT INTO topics (slug, title) VALUES ($1, 'Rolled back')", [topic]);
      await client.query("SELECT 1 / 0");
    })).rejects.toMatchObject({ code: "22012" });
    expect(await queryRows("SELECT 1 FROM topics WHERE slug = $1", [topic])).toEqual([]);
    expect(await queryRows<{ ok: number }>("SELECT 1 AS ok")).toEqual([{ ok: 1 }]);
  });

  it("logs an idle connection error from either pool as a JSON line", async () => {
    await queryRows("SELECT 1");
    await queryLookupRows("SELECT 1");
    const pools = globalThis as typeof globalThis & { knowledgeBasePool?: Pool; knowledgeBaseLookupPool?: Pool };
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      pools.knowledgeBasePool!.emit("error", new Error("terminating connection due to administrator command"));
      pools.knowledgeBaseLookupPool!.emit("error", new Error("Connection terminated unexpectedly"));
      expect(logged.mock.calls.map(([line]) => JSON.parse(String(line)))).toEqual([
        expect.objectContaining({
          level: "error",
          message: "PostgreSQL idle connection error.",
          error: { name: "Error", message: "terminating connection due to administrator command" },
        }),
        expect.objectContaining({
          level: "error",
          message: "PostgreSQL idle lookup connection error.",
          error: { name: "Error", message: "Connection terminated unexpectedly" },
        }),
      ]);
    } finally {
      logged.mockRestore();
    }
    expect(await queryRows<{ ok: number }>("SELECT 1 AS ok")).toEqual([{ ok: 1 }]);
  });
});

describe("proxy lookup pool", () => {
  it("uses its own connections with a 400 ms statement timeout", async () => {
    const [row] = await queryLookupRows<{ statement: string; app: string }>(
      "SELECT current_setting('statement_timeout') AS statement, current_setting('application_name') AS app",
    );
    expect(row).toEqual({ statement: "400ms", app: "unewhaven-kb-proxy" });
  });

  it("cancels a lookup in PostgreSQL once it runs past the timeout", async () => {
    const started = performance.now();
    await expect(queryLookupRows("SELECT pg_sleep(5)")).rejects.toMatchObject({ code: "57014" });
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it("answers while every page connection is busy", async () => {
    expect(await whilePagePoolIsBusy(() => queryLookupRows<{ ok: number }>("SELECT 1 AS ok"))).toEqual([{ ok: 1 }]);
  });
});

describe("article review version", () => {
  it("advances only when owner or review fields change", async () => {
    const owner = await createEditor("Owner");
    const { slug } = await createArticle();
    const version = async () => (await queryRows<{ version: string }>(
      "SELECT review_version::text AS version FROM articles WHERE slug = $1", [slug],
    ))[0].version;

    expect(await version()).toBe("0");
    await queryRows("UPDATE articles SET title = 'Retitled', body_text = 'Changed' WHERE slug = $1", [slug]);
    expect(await version()).toBe("0");
    await queryRows("UPDATE articles SET owner_id = $2 WHERE slug = $1", [slug, owner]);
    expect(await version()).toBe("1");
    // Setting the same values is not a change.
    await queryRows("UPDATE articles SET owner_id = $2 WHERE slug = $1", [slug, owner]);
    expect(await version()).toBe("1");
    await queryRows("UPDATE articles SET review_due_on = '2030-01-01', last_reviewed_at = now() WHERE slug = $1", [slug]);
    expect(await version()).toBe("2");
  });
});

describe("readLockedArticle", () => {
  it("returns the primary topic first, then additional topics, and refuses a stale version token", async () => {
    const { slug, topicSlug } = await createArticle();
    const extra = await createTopic();
    await queryRows("INSERT INTO article_topics (article_slug, topic_slug) VALUES ($1, $2), ($1, $3)", [slug, topicSlug, extra]);
    const [{ token }] = await queryRows<{ token: string }>(
      `SELECT to_char(updated AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS token FROM articles WHERE slug = $1`,
      [slug],
    );

    const [current, stale] = await withTransaction(async (client) => [
      await readLockedArticle(client, slug, token),
      await readLockedArticle(client, slug, "2000-01-01T00:00:00.000000Z"),
    ]);
    expect(current).toMatchObject({ slug, topicSlug, topicSlugs: [topicSlug, extra], published: true, reviewToken: "0" });
    expect(stale).toBeNull();
  });
});
