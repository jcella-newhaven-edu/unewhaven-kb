import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAdminSession } from "@/lib/admin/auth";
import { listSearchMisses, recordSearchMiss, resetSearchMissCaps } from "@/lib/data/search-insights";
import { queryRows } from "@/lib/postgres";

vi.mock("@/lib/admin/auth", () => ({ getAdminSession: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((location: string) => {
    throw new Error(`redirect ${location}`);
  }),
}));

// The database's Connecticut day, which is the app's site day too outside the moment around
// midnight, so a test never depends on the machine's time zone.
const today = "(statement_timestamp() AT TIME ZONE 'America/New_York')::date";

/** Distinct labels made only of letters, which searchMissLabel() accepts. */
function label(index: number) {
  const letters = index.toString(26).split("").map((digit) => String.fromCharCode(97 + parseInt(digit, 26))).join("");
  return `term ${letters.padStart(2, "a")}`;
}

function client(index: number) {
  return `198.51.100.${index}`;
}

async function todaysHits() {
  const rows = await queryRows<{ query: string; hits: number }>(
    `SELECT query, hits FROM search_no_result_daily WHERE query_date = ${today}`,
  );
  return Object.fromEntries(rows.map(({ query, hits }) => [query, hits]));
}

async function count(sql: string) {
  const [{ count: total }] = await queryRows<{ count: number }>(`SELECT (${sql})::integer AS count`);
  return total;
}

beforeEach(async () => {
  // The daily caps count every label, so each test starts from an empty day, and no client has
  // added a label yet.
  await queryRows("TRUNCATE search_no_result_daily");
  resetSearchMissCaps();
});

describe("recordSearchMiss", () => {
  it("counts a label once per client per day", async () => {
    await recordSearchMiss("Reset  Password", client(1));
    await recordSearchMiss("reset password", client(1));
    await recordSearchMiss("RESET PASSWORD", `10.0.0.9, ${client(1)}`);
    expect(await todaysHits()).toEqual({ "reset password": 1 });

    await recordSearchMiss("reset password", client(2));
    expect(await todaysHits()).toEqual({ "reset password": 2 });
  });

  it("counts an IPv6 /64 as one client", async () => {
    await recordSearchMiss("printer setup", "2001:db8:1:2::10");
    await recordSearchMiss("printer setup", "2001:db8:1:2:aaaa::1");
    await recordSearchMiss("printer setup", "2001:db8:1:3::10");
    expect(await todaysHits()).toEqual({ "printer setup": 2 });
  });

  it("ignores queries that are not recorded as labels", async () => {
    await recordSearchMiss("x", client(1));
    await recordSearchMiss("bearer abcdef", client(1));
    await recordSearchMiss("user 12345", client(1));
    expect(await todaysHits()).toEqual({});
  });

  it("measures a label as the database does, so letters outside the Basic Multilingual Plane fit its limits", async () => {
    // One such letter is two UTF-16 units but one character to char_length(), too short to record.
    await expect(recordSearchMiss("\u{20000}", client(1))).resolves.toBeUndefined();
    expect(await todaysHits()).toEqual({});
    const long = `${"\u{20000}".repeat(20)} ${"\u{20001}".repeat(20)}`;
    await recordSearchMiss("\u{20000}\u{20001}", client(1));
    await recordSearchMiss(long, client(1));
    expect(await todaysHits()).toEqual({ "\u{20000}\u{20001}": 1, [long]: 1 });
  });

  it("lets one client add at most 10 labels a day", async () => {
    for (let index = 0; index < 12; index += 1) await recordSearchMiss(label(index), client(1));
    expect(Object.keys(await todaysHits()).sort()).toEqual(Array.from({ length: 10 }, (_, index) => label(index)).sort());

    // A label the client already added does not count again; another client is unaffected.
    await recordSearchMiss(label(0), client(1));
    await recordSearchMiss(label(11), client(2));
    expect(await todaysHits()).toMatchObject({ [label(0)]: 1, [label(11)]: 1 });
  });

  it("stops adding new labels at 500 a day, but still counts existing ones", async () => {
    await queryRows(
      `INSERT INTO search_no_result_daily (query_date, query)
       SELECT ${today}, 'filler ' || n FROM generate_series(1, 499) AS n`,
    );
    await recordSearchMiss("last label", client(1));
    expect(await count(`SELECT count(*) FROM search_no_result_daily WHERE query_date = ${today}`)).toBe(500);

    await recordSearchMiss("one too many", client(2));
    expect(await todaysHits()).not.toHaveProperty("one too many");

    await recordSearchMiss("last label", client(3));
    expect(await todaysHits()).toMatchObject({ "last label": 2 });
    expect(await count(`SELECT count(*) FROM search_no_result_daily WHERE query_date = ${today}`)).toBe(500);

    // The refused miss used up neither the label nor one of the client's 10 labels: once there is
    // room, the client can add it and 9 more.
    await queryRows("DELETE FROM search_no_result_daily WHERE query LIKE 'filler %'");
    await recordSearchMiss("one too many", client(2));
    for (let index = 0; index < 10; index += 1) await recordSearchMiss(label(index), client(2));
    expect(await todaysHits()).toMatchObject({ "one too many": 1, [label(8)]: 1 });
    expect(await todaysHits()).not.toHaveProperty(label(9));
  });

  it("counts a label again when the database couldn't record it", async () => {
    // A constraint that refuses one label stands in for a failed statement.
    await queryRows("ALTER TABLE search_no_result_daily ADD CONSTRAINT refuse_printer CHECK (query <> 'printer setup')");
    try {
      await expect(recordSearchMiss("printer setup", client(1))).rejects.toThrow(/refuse_printer/);
    } finally {
      await queryRows("ALTER TABLE search_no_result_daily DROP CONSTRAINT refuse_printer");
    }
    await recordSearchMiss("printer setup", client(1));
    expect(await todaysHits()).toEqual({ "printer setup": 1 });
  });

  it("stores nothing about who searched, so nothing of it outlives the day", async () => {
    await recordSearchMiss("reset password", client(1));
    expect(await queryRows("SELECT to_regclass('public.search_no_result_clients') AS clients")).toEqual([{ clients: null }]);
    const columns = await queryRows<{ column: string }>(
      `SELECT column_name AS column FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name LIKE 'search_no_result%' ORDER BY column_name`,
    );
    expect(columns.map(({ column }) => column)).toEqual(["hits", "query", "query_date"]);
  });

  it("keeps 30 days of labels", async () => {
    await queryRows(
      `INSERT INTO search_no_result_daily (query_date, query, hits) VALUES
         (${today} - 30, 'too old', 3), (${today} - 29, 'oldest kept', 4), (${today} - 1, 'yesterday', 5)`,
    );

    await recordSearchMiss("new today", client(1));

    const labels = await queryRows<{ query: string; age: number; hits: number }>(
      `SELECT query, (${today} - query_date) AS age, hits FROM search_no_result_daily ORDER BY age DESC`,
    );
    expect(labels).toEqual([
      { query: "oldest kept", age: 29, hits: 4 },
      { query: "yesterday", age: 1, hits: 5 },
      { query: "new today", age: 0, hits: 1 },
    ]);
  });
});

describe("the Connecticut day", () => {
  // 3:30 AM UTC on Dec 25 is still the evening of Dec 24 in Connecticut.
  const evening = new Date("2026-12-25T03:30:00Z");

  it("files a miss under the Connecticut day, not the UTC one", async () => {
    await recordSearchMiss("late night search", client(1), evening);
    const rows = await queryRows<{ query: string; date: string }>(
      "SELECT query, to_char(query_date, 'YYYY-MM-DD') AS date FROM search_no_result_daily",
    );
    expect(rows).toEqual([{ query: "late night search", date: "2026-12-24" }]);
  });

  it("lets a client count a label again, and add 10 new ones, when the Connecticut day changes", async () => {
    await recordSearchMiss("late night search", client(1), evening);
    await recordSearchMiss("late night search", client(1), evening);
    for (let index = 0; index < 9; index += 1) await recordSearchMiss(label(index), client(1), evening);
    // 4:30 AM UTC on Dec 25 is 11:30 PM on Dec 24 in Connecticut, and 5:30 AM is Dec 25.
    await recordSearchMiss(label(9), client(1), new Date("2026-12-25T04:30:00Z"));
    const midnight = new Date("2026-12-25T05:30:00Z");
    await recordSearchMiss("late night search", client(1), midnight);
    for (let index = 0; index < 9; index += 1) await recordSearchMiss(label(index + 10), client(1), midnight);
    const rows = await queryRows<{ date: string; labels: number; hits: number }>(
      `SELECT to_char(query_date, 'YYYY-MM-DD') AS date, count(*)::integer AS labels, sum(hits)::integer AS hits
       FROM search_no_result_daily GROUP BY query_date ORDER BY query_date`,
    );
    expect(rows).toEqual([{ date: "2026-12-24", labels: 10, hits: 10 }, { date: "2026-12-25", labels: 10, hits: 10 }]);
  });

  it("lists the last 30 Connecticut days and deletes older labels", async () => {
    vi.mocked(getAdminSession).mockResolvedValue({ id: "ada", displayName: "Ada", email: null, role: "admin" });
    await queryRows(
      `INSERT INTO search_no_result_daily (query_date, query, hits) VALUES
         ('2026-11-24', 'too old', 3), ('2026-11-25', 'oldest kept', 4), ('2026-12-24', 'oldest kept', 1)`,
    );
    expect(await listSearchMisses(evening)).toEqual([{ query: "oldest kept", count: 5, date: "2026-12-24" }]);
    expect(await count("SELECT count(*) FROM search_no_result_daily WHERE query = 'too old'")).toBe(0);
  });
});
