import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { submitArticleFeedback } from "@/app/articles/feedback-actions";
import { feedbackReasons, isFeedbackReason } from "@/lib/article-feedback";
import {
  claimFeedbackSlot,
  FEEDBACK_MIN_SAMPLE,
  FEEDBACK_PER_ADDRESS_PER_ARTICLE,
  parseArticleFeedback,
  resetFeedbackSlots,
  summarizeArticleFeedback,
} from "@/lib/data/article-feedback";
import { log } from "@/lib/log";
import { queryRows } from "@/lib/postgres";

const { forwardedFor } = vi.hoisted(() => ({ forwardedFor: { value: "198.51.100.7" as string | null } }));

vi.mock("@/lib/postgres", () => ({ queryRows: vi.fn() }));
vi.mock("@/lib/admin/auth", () => ({ getAdminSession: vi.fn() }));
vi.mock("@/lib/log", () => ({ log: vi.fn() }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(forwardedFor.value ? { "x-forwarded-for": forwardedFor.value } : {}),
}));

beforeEach(() => {
  resetFeedbackSlots();
  forwardedFor.value = "198.51.100.7";
  vi.mocked(queryRows).mockReset();
  vi.mocked(log).mockReset();
});

describe("parseArticleFeedback", () => {
  it("accepts a yes, a no, and a no with one of the fixed reasons", () => {
    expect(parseArticleFeedback({ slug: "vpn", helpful: true })).toEqual({ slug: "vpn", helpful: true, reason: null });
    expect(parseArticleFeedback({ slug: "vpn", helpful: false, reason: null })).toEqual({ slug: "vpn", helpful: false, reason: null });
    for (const { id } of feedbackReasons) {
      expect(parseArticleFeedback({ slug: "vpn", helpful: false, reason: id })).toEqual({ slug: "vpn", helpful: false, reason: id });
    }
  });

  it.each([
    ["nothing", undefined],
    ["a string", "vpn"],
    ["an array", ["vpn", true]],
    ["no slug", { helpful: true }],
    ["an empty slug", { slug: "", helpful: true }],
    ["a slug with a slash", { slug: "a/b", helpful: true }],
    ["a slug with a control character", { slug: "a\0b", helpful: true }],
    ["a long slug", { slug: "a".repeat(201), helpful: true }],
    ["a helpful that is not a boolean", { slug: "vpn", helpful: "yes" }],
    ["an unknown reason", { slug: "vpn", helpful: false, reason: "too long" }],
    ["free text as the reason", { slug: "vpn", helpful: false, reason: "my password is hunter2" }],
    ["a reason with a yes", { slug: "vpn", helpful: true, reason: "outdated" }],
  ])("rejects %s", (_name, input) => {
    expect(parseArticleFeedback(input)).toBeNull();
  });

  it("knows the four reasons, which are also the table's column names", () => {
    expect(feedbackReasons.map(({ id }) => id)).toEqual(["outdated", "steps_failed", "hard_to_follow", "not_what_i_needed"]);
    expect(isFeedbackReason("outdated")).toBe(true);
    expect(isFeedbackReason("helpful")).toBe(false);
  });
});

describe("claimFeedbackSlot", () => {
  const now = new Date("2026-12-24T15:00:00Z");
  // Just after midnight in Connecticut (EST, UTC-5), when its next day starts.
  const nextDay = new Date("2026-12-25T05:00:01Z");

  function claimAll(times: number, slug: string, forwardedFor: string, at = now) {
    return Array.from({ length: times }, () => claimFeedbackSlot(slug, forwardedFor, at).status);
  }

  it("lets readers who share an address answer, up to a cap per address per article per day", () => {
    expect(FEEDBACK_PER_ADDRESS_PER_ARTICLE).toBe(10);
    expect(claimAll(FEEDBACK_PER_ADDRESS_PER_ARTICLE, "vpn", "198.51.100.1")).toEqual(Array(10).fill("claimed"));
    expect(claimFeedbackSlot("vpn", "198.51.100.1", now).status).toBe("limited");
    // The proxy appends the address it saw, so only the last entry counts.
    expect(claimFeedbackSlot("vpn", "203.0.113.9, 198.51.100.1", now).status).toBe("limited");
    expect(claimFeedbackSlot("vpn", "198.51.100.2", now).status).toBe("claimed");
    expect(claimFeedbackSlot("wifi", "198.51.100.1", now).status).toBe("claimed");
    expect(claimFeedbackSlot("vpn", "198.51.100.1", nextDay).status).toBe("claimed");
  });

  it("starts a new day at midnight in Connecticut, not at midnight UTC", () => {
    claimAll(FEEDBACK_PER_ADDRESS_PER_ARTICLE, "vpn", "198.51.100.1");
    // 7:30 PM in Connecticut, already the next day in UTC: still the same day's cap.
    expect(claimFeedbackSlot("vpn", "198.51.100.1", new Date("2026-12-25T00:30:00Z")).status).toBe("limited");
    expect(claimFeedbackSlot("vpn", "198.51.100.1", nextDay).status).toBe("claimed");
  });

  it("marks only an address's first answer for an article each day as a new reader", () => {
    const first = (slug: string, forwardedFor: string, at = now) => {
      const claim = claimFeedbackSlot(slug, forwardedFor, at);
      return claim.status === "claimed" ? claim.first : null;
    };
    expect(first("vpn", "198.51.100.1")).toBe(true);
    expect(first("vpn", "198.51.100.1")).toBe(false);
    expect(first("vpn", "203.0.113.9, 198.51.100.1")).toBe(false);
    expect(first("vpn", "198.51.100.2")).toBe(true);
    expect(first("wifi", "198.51.100.1")).toBe(true);
    expect(first("vpn", "198.51.100.1", nextDay)).toBe(true);
  });

  it("makes the first answer first again when it is given back, and refuses the rest of the day once exhausted", () => {
    const claim = claimFeedbackSlot("vpn", "198.51.100.1", now);
    if (claim.status !== "claimed") throw new Error("expected a claim");
    claim.release();
    const again = claimFeedbackSlot("vpn", "198.51.100.1", now);
    if (again.status !== "claimed") throw new Error("expected a claim");
    expect(again.first).toBe(true);
    again.exhaust();
    again.release();
    expect(claimFeedbackSlot("vpn", "198.51.100.1", now).status).toBe("limited");
    expect(claimFeedbackSlot("vpn", "198.51.100.2", now).status).toBe("claimed");
  });

  it("doesn't give an answer back after another answer from the address used up its answers", () => {
    // Two answers in flight at once: the article refuses the second as a reader, then the first fails.
    const inFlight = claimFeedbackSlot("vpn", "198.51.100.1", now);
    const refused = claimFeedbackSlot("vpn", "198.51.100.1", now);
    if (inFlight.status !== "claimed" || refused.status !== "claimed") throw new Error("expected claims");
    refused.exhaust();
    inFlight.release();
    expect(claimFeedbackSlot("vpn", "198.51.100.1", now).status).toBe("limited");
  });

  it("gives an answer back when it is released, once", () => {
    claimAll(FEEDBACK_PER_ADDRESS_PER_ARTICLE - 1, "vpn", "198.51.100.1");
    const claim = claimFeedbackSlot("vpn", "198.51.100.1", now);
    if (claim.status !== "claimed") throw new Error("expected a claim");
    expect(claimFeedbackSlot("vpn", "198.51.100.1", now).status).toBe("limited");
    claim.release();
    claim.release();
    expect(claimFeedbackSlot("vpn", "198.51.100.1", now).status).toBe("claimed");
    expect(claimFeedbackSlot("vpn", "198.51.100.1", now).status).toBe("limited");
  });

  it("stops remembering new addresses past 100,000 a day, but keeps counting known ones", () => {
    for (let index = 0; index < 100_000; index += 1) {
      claimFeedbackSlot("vpn", `10.${index >> 16}.${(index >> 8) & 255}.${index & 255}`, now);
    }
    expect(claimFeedbackSlot("vpn", "198.51.100.1", now).status).toBe("limited");
    expect(claimFeedbackSlot("vpn", "10.0.0.0", now).status).toBe("claimed");
    // A new day starts empty.
    expect(claimFeedbackSlot("vpn", "198.51.100.1", nextDay).status).toBe("claimed");
  });
});

describe("submitArticleFeedback", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function databaseAnswers(found: boolean, counted: boolean) {
    vi.mocked(queryRows).mockResolvedValue([{ found, counted }]);
  }

  it("records a valid answer with fixed counts, the slug and the app's Connecticut day as parameters", async () => {
    // 10:30 PM in Connecticut, already Dec 25 in UTC: the day is the site's, as article views count
    // it, and comes from the app's clock, not the database's.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-25T03:30:00Z"));
    databaseAnswers(true, true);
    expect(await submitArticleFeedback({ slug: "vpn", helpful: false, reason: "hard_to_follow" })).toEqual({ status: "recorded" });
    const [sql, values] = vi.mocked(queryRows).mock.calls[0];
    expect(values).toEqual(["vpn", 0, 1, 0, 0, 1, 0, 1, 200, "2026-12-24"]);
    expect(sql).toContain("WHERE slug = $1 AND published");
    expect(sql).toContain("$10::date");
    expect(sql).not.toContain("statement_timestamp");
    expect(sql).not.toContain("vpn");
  });

  it("counts the address as a new reader only with its first answer for the article today", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-24T15:00:00Z"));
    const today = "2026-12-24";
    databaseAnswers(true, true);
    await submitArticleFeedback({ slug: "vpn", helpful: true });
    await submitArticleFeedback({ slug: "vpn", helpful: false });
    await submitArticleFeedback({ slug: "wifi", helpful: true });
    expect(vi.mocked(queryRows).mock.calls.map(([, values]) => values)).toEqual([
      ["vpn", 1, 0, 0, 0, 0, 0, 1, 200, today],
      ["vpn", 0, 1, 0, 0, 0, 0, 0, 200, today],
      ["wifi", 1, 0, 0, 0, 0, 0, 1, 200, today],
    ]);
  });

  it("refuses invalid input without touching the database", async () => {
    expect(await submitArticleFeedback({ slug: "vpn", helpful: true, reason: "outdated" })).toEqual({ status: "error" });
    expect(await submitArticleFeedback("vpn")).toEqual({ status: "error" });
    expect(queryRows).not.toHaveBeenCalled();
  });

  it("counts several answers from one address, as from readers behind a campus NAT", async () => {
    databaseAnswers(true, true);
    expect(await submitArticleFeedback({ slug: "vpn", helpful: true })).toEqual({ status: "recorded" });
    expect(await submitArticleFeedback({ slug: "vpn", helpful: false })).toEqual({ status: "recorded" });
    expect(queryRows).toHaveBeenCalledTimes(2);
  });

  it("drops answers past the per-address cap quietly, still thanking the visitor", async () => {
    databaseAnswers(true, true);
    for (let index = 0; index < FEEDBACK_PER_ADDRESS_PER_ARTICLE; index += 1) {
      await submitArticleFeedback({ slug: "vpn", helpful: true });
    }
    expect(await submitArticleFeedback({ slug: "vpn", helpful: true })).toEqual({ status: "recorded" });
    expect(queryRows).toHaveBeenCalledTimes(FEEDBACK_PER_ADDRESS_PER_ARTICLE);
  });

  it("thanks the visitor when the article's daily reader cap drops the answer, and drops the address's later answers", async () => {
    databaseAnswers(true, false);
    expect(await submitArticleFeedback({ slug: "vpn", helpful: true })).toEqual({ status: "recorded" });
    // Its next answer wouldn't be its first, so the database wouldn't check the cap again.
    databaseAnswers(true, true);
    expect(await submitArticleFeedback({ slug: "vpn", helpful: true })).toEqual({ status: "recorded" });
    expect(queryRows).toHaveBeenCalledTimes(1);
  });

  // Uses up all but one of the address's answers for the article today.
  function fillAllButOne(slug: string) {
    for (let index = 1; index < FEEDBACK_PER_ADDRESS_PER_ARTICLE; index += 1) claimFeedbackSlot(slug, forwardedFor.value);
  }

  it("reports an unknown or unpublished article as an error and gives the address its answer back", async () => {
    fillAllButOne("draft");
    databaseAnswers(false, false);
    expect(await submitArticleFeedback({ slug: "draft", helpful: true })).toEqual({ status: "error" });
    databaseAnswers(true, true);
    expect(await submitArticleFeedback({ slug: "draft", helpful: true })).toEqual({ status: "recorded" });
    expect(queryRows).toHaveBeenCalledTimes(2);
    // That was the last one.
    expect(await submitArticleFeedback({ slug: "draft", helpful: true })).toEqual({ status: "recorded" });
    expect(queryRows).toHaveBeenCalledTimes(2);
  });

  it("logs a database failure, returns an error instead of throwing, and gives the address its answer back", async () => {
    fillAllButOne("vpn");
    vi.mocked(queryRows).mockRejectedValueOnce(new Error("connection refused"));
    expect(await submitArticleFeedback({ slug: "vpn", helpful: true })).toEqual({ status: "error" });
    expect(log).toHaveBeenCalledWith("error", "Article feedback could not be recorded.", expect.objectContaining({ slug: "vpn" }));

    databaseAnswers(true, true);
    expect(await submitArticleFeedback({ slug: "vpn", helpful: true })).toEqual({ status: "recorded" });
    expect(queryRows).toHaveBeenCalledTimes(2);
  });

  it("counts clients without a forwarded address as one address", async () => {
    forwardedFor.value = null;
    databaseAnswers(true, true);
    for (let index = 0; index <= FEEDBACK_PER_ADDRESS_PER_ARTICLE; index += 1) {
      expect(await submitArticleFeedback({ slug: "vpn", helpful: true })).toEqual({ status: "recorded" });
    }
    expect(queryRows).toHaveBeenCalledTimes(FEEDBACK_PER_ADDRESS_PER_ARTICLE);
  });
});

describe("summarizeArticleFeedback", () => {
  const row = (slug: string, helpful: number, notHelpful: number, reasons: Partial<Record<string, number>> = {}) => ({
    slug,
    title: slug.toUpperCase(),
    published: true,
    helpful,
    notHelpful,
    readers: helpful + notHelpful,
    outdated: 0,
    steps_failed: 0,
    hard_to_follow: 0,
    not_what_i_needed: 0,
    ...reasons,
  });

  it("orders by answers and leaves small samples and all-yes articles out of the least helpful list", () => {
    const { articles, leastHelpful } = summarizeArticleFeedback([
      row("small", 0, FEEDBACK_MIN_SAMPLE - 1),
      row("mixed", 2, 4, { outdated: 3 }),
      row("worse", 1, 5),
      row("loved", 20, 0),
    ]);
    expect(articles.map(({ slug }) => slug)).toEqual(["loved", "mixed", "worse", "small"]);
    expect(articles.find(({ slug }) => slug === "mixed")).toMatchObject({ total: 6, helpfulPercent: 33, reasons: { outdated: 3 } });
    expect(leastHelpful.map(({ slug }) => slug)).toEqual(["worse", "mixed"]);
  });

  it("needs answers from enough readers, not just enough answers, for the least helpful list", () => {
    const { articles, leastHelpful } = summarizeArticleFeedback([
      // One address's answers, as many as the cap lets it send.
      { ...row("one-address", 0, FEEDBACK_PER_ADDRESS_PER_ARTICLE), readers: 1 },
      { ...row("few-readers", 2, 8), readers: FEEDBACK_MIN_SAMPLE - 1 },
      { ...row("enough-readers", 4, 6), readers: FEEDBACK_MIN_SAMPLE },
    ]);
    expect(articles.find(({ slug }) => slug === "one-address")).toMatchObject({ total: 10, readers: 1 });
    expect(leastHelpful.map(({ slug }) => slug)).toEqual(["enough-readers"]);
  });
});
