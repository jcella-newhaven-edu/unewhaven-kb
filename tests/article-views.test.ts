import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/article-views/route";
import {
  isLikelyBot,
  listArticleViews,
  parseArticleView,
  recordArticleView,
  resetArticleViewCaps,
  VIEW_RETENTION_DAYS,
  VIEWS_PER_ADDRESS_PER_ARTICLE,
  VIEWS_PER_ADDRESS_PER_DAY,
} from "@/lib/data/article-views";
import { getAdminSession } from "@/lib/admin/auth";
import { log } from "@/lib/log";
import { queryRows } from "@/lib/postgres";
import { resetThrottledLogs } from "@/lib/throttled-log";

vi.mock("@/lib/postgres", () => ({ queryRows: vi.fn() }));
vi.mock("@/lib/log", () => ({ log: vi.fn() }));
vi.mock("@/lib/admin/auth", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/admin/auth")>(),
  getAdminSession: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((location: string) => {
    throw new Error(`redirect ${location}`);
  }),
}));

const browser = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const address = "198.51.100.7";
// 3:30 AM UTC is still the previous day in Connecticut.
const lateEvening = new Date("2026-12-25T03:30:00Z");

function viewRequest(body: string | null, headers: Record<string, string> = {}) {
  return new NextRequest("http://127.0.0.1:3000/api/article-views", {
    method: "POST",
    body,
    headers: { "user-agent": browser, "x-forwarded-for": address, "sec-fetch-site": "same-origin", ...headers },
  });
}

// Every statement succeeds and finds the article.
function articleFound() {
  vi.mocked(queryRows).mockResolvedValue([{ "?column?": 1 }]);
}

beforeEach(() => {
  resetArticleViewCaps();
  resetThrottledLogs();
  vi.mocked(queryRows).mockReset();
  vi.mocked(log).mockReset();
  articleFound();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("parseArticleView", () => {
  it("accepts a slug", () => {
    expect(parseArticleView('{"slug":"reset-password"}')).toBe("reset-password");
  });

  it.each([
    ["not JSON", "reset-password"],
    ["null", "null"],
    ["an array", '["reset-password"]'],
    ["no slug", "{}"],
    ["a number", '{"slug":1}'],
    ["an empty slug", '{"slug":""}'],
    ["a slug with a slash", '{"slug":"a/b"}'],
    ["a long slug", JSON.stringify({ slug: "a".repeat(201) })],
  ])("rejects %s", (_name, text) => {
    expect(parseArticleView(text)).toBeNull();
  });
});

describe("isLikelyBot", () => {
  it.each([
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36",
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
    "curl/8.7.1",
    "python-requests/2.32.3",
    "",
  ])("treats %j as a bot", (agent) => {
    expect(isLikelyBot(agent)).toBe(true);
  });

  it.each([
    browser,
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14.7; rv:133.0) Gecko/20100101 Firefox/133.0",
  ])("counts %j", (agent) => {
    expect(isLikelyBot(agent)).toBe(false);
  });

  it("treats a missing user agent as a bot", () => {
    expect(isLikelyBot(null)).toBe(true);
  });
});

describe("POST /api/article-views", () => {
  it("records a view and answers 204 with no body", async () => {
    const response = await POST(viewRequest('{"slug":"reset-password"}'));
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(queryRows).toHaveBeenCalledTimes(1);
    expect(vi.mocked(queryRows).mock.calls[0][1]?.[0]).toBe("reset-password");
  });

  it("accepts a beacon's text/plain body and a request with no Sec-Fetch-Site header", async () => {
    const request = viewRequest('{"slug":"reset-password"}', { "content-type": "text/plain;charset=UTF-8" });
    request.headers.delete("sec-fetch-site");
    expect((await POST(request)).status).toBe(204);
    expect(queryRows).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["an empty body", ""],
    ["not JSON", "reset-password"],
    ["an invalid slug", '{"slug":"a/b"}'],
    ["a body over 1 KB", JSON.stringify({ slug: "a", pad: "x".repeat(2000) })],
  ])("answers 400 to %s and records nothing", async (_name, body) => {
    expect((await POST(viewRequest(body))).status).toBe(400);
    expect(queryRows).not.toHaveBeenCalled();
  });

  it("answers 400 to bytes that aren't UTF-8", async () => {
    const request = new NextRequest("http://127.0.0.1:3000/api/article-views", {
      method: "POST",
      body: new Uint8Array([0x7b, 0xff, 0xfe, 0x7d]),
      headers: { "user-agent": browser, "x-forwarded-for": address },
    });
    expect((await POST(request)).status).toBe(400);
    expect(queryRows).not.toHaveBeenCalled();
  });

  it.each([
    ["a bot", { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" }],
    ["no user agent", { "user-agent": "" }],
    ["another site's page", { "sec-fetch-site": "cross-site" }],
    ["a same-site subdomain's page", { "sec-fetch-site": "same-site" }],
    ["Global Privacy Control", { "sec-gpc": "1" }],
    ["an admin session cookie", { cookie: `kb-admin-session=${"a".repeat(43)}` }],
    ["an admin session cookie over HTTPS", { cookie: `__Host-kb-admin-session=${"b".repeat(43)}` }],
  ])("answers 204 without counting %s", async (_name, headers) => {
    expect((await POST(viewRequest('{"slug":"reset-password"}', headers))).status).toBe(204);
    expect(queryRows).not.toHaveBeenCalled();
  });

  it("counts a browser whose admin cookie isn't shaped like a session, and ignores Do Not Track", async () => {
    expect((await POST(viewRequest('{"slug":"reset-password"}', { cookie: "kb-admin-session=x", dnt: "1" }))).status).toBe(204);
    expect(queryRows).toHaveBeenCalledTimes(1);
  });

  it("still answers 204 when the database is down, logging at most once a minute", async () => {
    vi.mocked(queryRows).mockRejectedValue(new Error("connect ECONNREFUSED"));
    for (let index = 0; index < 3; index += 1) {
      expect((await POST(viewRequest('{"slug":"reset-password"}'))).status).toBe(204);
    }
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith("error", "An article view could not be recorded.", expect.objectContaining({ error: expect.any(Error) }));
  });
});

describe("recordArticleView", () => {
  it("stores only the slug and the Connecticut day: no address, hash, cookie or user agent", async () => {
    expect(await recordArticleView("reset-password", `203.0.113.4, ${address}`, lateEvening)).toBe("recorded");
    const [[sql, params]] = vi.mocked(queryRows).mock.calls;
    expect(params).toEqual(["reset-password", "2026-12-24"]);
    expect(sql).toContain("INSERT INTO article_view_daily AS v (article_slug, day, views)");
    expect(sql).not.toMatch(/address|hash|agent|cookie/i);
  });

  it("counts only published articles, and gives the view back for an unknown one", async () => {
    vi.mocked(queryRows).mockResolvedValue([]);
    expect(await recordArticleView("missing", address)).toBe("not-found");
    expect(vi.mocked(queryRows).mock.calls[0][0]).toContain("WHERE slug = $1 AND published");
    // Released, so an address that tried unknown slugs can still count its full allowance.
    articleFound();
    for (let index = 0; index < VIEWS_PER_ADDRESS_PER_ARTICLE; index += 1) {
      expect(await recordArticleView("missing", address)).toBe("recorded");
    }
  });

  it("caps each address per article per day, separately for each article and address", async () => {
    for (let index = 0; index < VIEWS_PER_ADDRESS_PER_ARTICLE; index += 1) {
      expect(await recordArticleView("vpn", address, lateEvening)).toBe("recorded");
    }
    expect(await recordArticleView("vpn", address, lateEvening)).toBe("limited");
    // The proxy appends the real address last; earlier entries are the client's own claim.
    expect(await recordArticleView("vpn", `198.51.100.99, ${address}`, lateEvening)).toBe("limited");
    expect(await recordArticleView("vpn", "198.51.100.8", lateEvening)).toBe("recorded");
    expect(await recordArticleView("wifi", address, lateEvening)).toBe("recorded");
    // A new Connecticut day starts at midnight there, not at midnight UTC.
    expect(await recordArticleView("vpn", address, new Date("2026-12-25T04:59:00Z"))).toBe("limited");
    expect(await recordArticleView("vpn", address, new Date("2026-12-25T05:00:01Z"))).toBe("recorded");
    const limitedCalls = VIEWS_PER_ADDRESS_PER_ARTICLE + 3;
    expect(queryRows).toHaveBeenCalledTimes(limitedCalls);
  });

  it("caps each address across all articles per day", async () => {
    for (let index = 0; index < VIEWS_PER_ADDRESS_PER_DAY; index += 1) {
      expect(await recordArticleView(`article-${index}`, address, lateEvening)).toBe("recorded");
    }
    expect(await recordArticleView("one-more", address, lateEvening)).toBe("limited");
    expect(await recordArticleView("one-more", "198.51.100.8", lateEvening)).toBe("recorded");
  });

  it("gives the view back when the database fails", async () => {
    vi.mocked(queryRows).mockRejectedValueOnce(new Error("down"));
    await expect(recordArticleView("vpn", address)).rejects.toThrow("down");
    for (let index = 0; index < VIEWS_PER_ADDRESS_PER_ARTICLE; index += 1) {
      expect(await recordArticleView("vpn", address)).toBe("recorded");
    }
  });

  it(`deletes counts older than ${VIEW_RETENTION_DAYS} days with the first view each day`, async () => {
    await recordArticleView("vpn", address, lateEvening);
    await recordArticleView("wifi", address, lateEvening);
    await recordArticleView("vpn", address, new Date("2026-12-25T12:00:00Z"));
    const statements = vi.mocked(queryRows).mock.calls.map(([sql]) => sql);
    expect(statements[0]).toContain(`DELETE FROM article_view_daily WHERE day < $2::date - ${VIEW_RETENTION_DAYS - 1}`);
    expect(statements[1]).not.toContain("DELETE");
    expect(statements[2]).toContain("DELETE FROM article_view_daily");
  });

  it("tries the deletion again after a failed first view of the day", async () => {
    vi.mocked(queryRows).mockRejectedValueOnce(new Error("down"));
    await expect(recordArticleView("vpn", address, lateEvening)).rejects.toThrow();
    await recordArticleView("vpn", address, lateEvening);
    expect(vi.mocked(queryRows).mock.calls[1][0]).toContain("DELETE FROM article_view_daily");
  });
});

describe("listArticleViews", () => {
  it("needs a signed-in admin session", async () => {
    vi.mocked(getAdminSession).mockResolvedValue(null);
    await expect(listArticleViews()).rejects.toThrow("redirect /admin");
    expect(queryRows).not.toHaveBeenCalled();
  });

  it("deletes old counts, then returns 30-day and 7-day totals by slug for the Connecticut day", async () => {
    vi.mocked(getAdminSession).mockResolvedValue({ id: "sam", displayName: "Sam", email: null, role: "student_worker" });
    vi.mocked(queryRows).mockResolvedValueOnce([]).mockResolvedValueOnce([{ slug: "vpn", total: 12, recent: 3 }]);
    const views = await listArticleViews(lateEvening);
    expect(views.get("vpn")).toEqual({ total: 12, recent: 3 });
    expect(views.has("__proto__")).toBe(false);
    const [[deleted, deleteParams], [, readParams]] = vi.mocked(queryRows).mock.calls;
    expect(deleted).toBe(`DELETE FROM article_view_daily WHERE day < $1::date - ${VIEW_RETENTION_DAYS - 1}`);
    expect(deleteParams).toEqual(["2026-12-24"]);
    expect(readParams).toEqual(["2026-12-24"]);
  });
});
