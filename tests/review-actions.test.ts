// Mark reviewed and the history panel's revision text, with the database and session stubbed:
// what they accept from the form, and where Mark reviewed sends the editor back to.
import type { PoolClient } from "pg";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { redirect } from "next/navigation";
import { getAdminSession, readAdminSession } from "@/lib/admin/auth";
import { markArticleReviewed } from "@/lib/admin/review-actions";
import { readArticleRevisionText } from "@/lib/admin/revision-actions";
import { queryRows, withTransaction } from "@/lib/postgres";

vi.mock("@/lib/admin/auth", () => ({ readAdminSession: vi.fn(), getAdminSession: vi.fn() }));
vi.mock("@/lib/admin/audit", () => ({ auditActor: vi.fn(), recordAudit: vi.fn() }));
vi.mock("@/lib/postgres", () => ({ queryRows: vi.fn(), withTransaction: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn(), RedirectType: { replace: "replace" } }));

const editor = { id: "e", displayName: "Pat Editor", email: null, role: "editor" } as const;
const version = "2026-12-31T14:05:09.123456Z";

function reviewForm(fields: Record<string, string | string[]> = {}) {
  const form = new FormData();
  const values = { slug: "vpn-setup", updatedToken: version, reviewToken: "3", reviewDueOn: "2027-06-30", ...fields };
  for (const [name, value] of Object.entries(values)) {
    for (const item of Array.isArray(value) ? value : [value]) form.append(name, item);
  }
  return form;
}

/** A transaction whose article is current, so Mark reviewed records the review. */
function currentArticle() {
  const query = vi.fn()
    .mockResolvedValueOnce({ rows: [{ title: "VPN setup", reviewDueOn: null, trashed: false, current: true }] })
    .mockResolvedValueOnce({ rowCount: 1 });
  vi.mocked(withTransaction).mockImplementation(async (work) => work({ query } as unknown as PoolClient));
  return query;
}

beforeEach(() => {
  vi.mocked(readAdminSession).mockReset().mockResolvedValue(editor);
  vi.mocked(getAdminSession).mockReset().mockResolvedValue(editor);
  vi.mocked(withTransaction).mockReset();
  vi.mocked(queryRows).mockReset();
  vi.mocked(redirect).mockReset();
});

describe("markArticleReviewed", () => {
  it.each([
    ["an impossible date", { reviewDueOn: "2027-02-30" }],
    ["two dates", { reviewDueOn: ["2027-06-30", "2027-07-01"] }],
  ])("refuses %s before touching the database", async (_name, fields) => {
    expect(await markArticleReviewed({}, reviewForm(fields))).toEqual({ fieldErrors: { reviewDueOn: "Enter a valid review date." } });
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("records the next review date, or none when the field is empty", async () => {
    const query = currentArticle();
    await markArticleReviewed({}, reviewForm());
    expect(query.mock.calls[1][1]).toEqual(["vpn-setup", version, "3", "2027-06-30", "e", "editor"]);

    const cleared = currentArticle();
    await markArticleReviewed({}, reviewForm({ reviewDueOn: "" }));
    expect(cleared.mock.calls[1][1]).toEqual(["vpn-setup", version, "3", null, "e", "editor"]);
  });

  it.each([
    ["every filter and the sort", "status=published&q=vpn&review=due&owner=me&audience=students&sort=title&dir=desc&page=2",
      "/admin?reviewed=1&status=published&q=vpn&review=due&owner=me&audience=students&sort=title&dir=desc"],
    // Losing the only filter would make the address a plain visit, which opens My reviews instead.
    ["the audience filter alone", "audience=students", "/admin?reviewed=1&audience=students"],
    ["nothing", "", "/admin?reviewed=1"],
  ])("goes back to the list with %s from the list's address", async (_name, returnQuery, address) => {
    currentArticle();
    await markArticleReviewed({}, reviewForm({ returnQuery }));
    expect(redirect).toHaveBeenCalledExactlyOnceWith(address, "replace");
  });
});

describe("readArticleRevisionText", () => {
  it.each(["0", "01", "9223372036854775808", "", 7, null])("refuses the revision ID %j before touching the database", async (id) => {
    expect(await readArticleRevisionText("vpn-setup", id)).toEqual({ error: "Choose an existing article revision." });
    expect(queryRows).not.toHaveBeenCalled();
  });

  it("looks up a revision ID up to PostgreSQL's largest bigint", async () => {
    vi.mocked(queryRows).mockResolvedValue([{ bodyText: "Old text" }]);
    expect(await readArticleRevisionText("vpn-setup", "9223372036854775807")).toEqual({ bodyText: "Old text" });
    expect(vi.mocked(queryRows).mock.calls[0][1]).toEqual(["vpn-setup", "9223372036854775807"]);
  });
});
