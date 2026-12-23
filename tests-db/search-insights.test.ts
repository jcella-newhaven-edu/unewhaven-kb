import { beforeEach, describe, expect, it } from "vitest";
import { recordSearchMiss } from "@/lib/data/search-insights";
import { queryRows } from "@/lib/postgres";

// The same day the app uses, so a test never depends on the machine's time zone.
const today = "(statement_timestamp() AT TIME ZONE 'UTC')::date";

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
  // The daily caps count every label, so each test starts from an empty day.
  await queryRows("TRUNCATE search_no_result_daily, search_no_result_clients");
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
    expect(await count("SELECT count(*) FROM search_no_result_clients")).toBe(0);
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
    // The refused miss does not use up the client's own allowance either.
    expect(await count("SELECT count(*) FROM search_no_result_clients")).toBe(1);

    await recordSearchMiss("last label", client(3));
    expect(await todaysHits()).toMatchObject({ "last label": 2 });
    expect(await count(`SELECT count(*) FROM search_no_result_daily WHERE query_date = ${today}`)).toBe(500);
  });

  it("keeps 30 days of labels and only today's client rows", async () => {
    const hash = "'\\x" + "ab".repeat(32) + "'::bytea";
    await queryRows(
      `INSERT INTO search_no_result_daily (query_date, query, hits) VALUES
         (${today} - 30, 'too old', 3), (${today} - 29, 'oldest kept', 4), (${today} - 1, 'yesterday', 5)`,
    );
    await queryRows(
      `INSERT INTO search_no_result_clients (query_date, client_hash, query) VALUES
         (${today} - 1, ${hash}, 'yesterday'), (${today}, ${hash}, 'today')`,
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
    const clients = await queryRows<{ query: string }>("SELECT query FROM search_no_result_clients ORDER BY query");
    expect(clients).toEqual([{ query: "new today" }, { query: "today" }]);
  });
});
