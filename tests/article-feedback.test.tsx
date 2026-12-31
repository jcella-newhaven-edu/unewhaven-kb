import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ArticleFeedback, { ANSWERED_KEY_PREFIX } from "@/components/ArticleFeedback";
import { submitArticleFeedback } from "@/app/articles/feedback-actions";
import ArticleFeedbackReport from "@/app/admin/article-feedback-report";
import type { ArticleFeedbackSummary } from "@/lib/data/article-feedback";
import { siteDay } from "@/lib/date-format";
import { axeViolations } from "./axe";

vi.mock("@/app/articles/feedback-actions", () => ({ submitArticleFeedback: vi.fn() }));
vi.mock("@/lib/postgres", () => ({ queryRows: vi.fn() }));
vi.mock("@/lib/admin/auth", () => ({ getAdminSession: vi.fn() }));

/** Another tab records an answer for the article, as the browser reports it to this one. */
function answerInAnotherTab(slug: string) {
  const key = `${ANSWERED_KEY_PREFIX}${slug}`;
  localStorage.setItem(key, today());
  act(() => { window.dispatchEvent(new StorageEvent("storage", { key, newValue: today() })); });
}

function widget() {
  return screen.getByRole("region", { name: "Was this guide helpful?" });
}

const today = () => siteDay(new Date());

beforeEach(() => {
  vi.mocked(submitArticleFeedback).mockReset();
  vi.mocked(submitArticleFeedback).mockResolvedValue({ status: "recorded" });
});

describe("ArticleFeedback", () => {
  it("sends a yes, moves focus to the thank-you once, and remembers the answer for today", async () => {
    const user = userEvent.setup();
    render(<ArticleFeedback slug="vpn-setup" />);
    const status = within(widget()).getByRole("status");
    expect(status.textContent).toBe("");

    await user.click(within(widget()).getByRole("button", { name: "Yes" }));
    expect(submitArticleFeedback).toHaveBeenCalledWith({ slug: "vpn-setup", helpful: true, reason: null });
    const thanks = within(widget()).getByText("Thank you for your feedback.");
    expect(document.activeElement).toBe(thanks);
    // Focus reads the thank-you; a live region around it would read it again.
    expect(thanks.closest("[role=status], [role=alert], [aria-live]")).toBeNull();
    expect(status.textContent).toBe("");
    expect(within(widget()).queryByRole("button")).toBeNull();
    expect(localStorage.getItem(`${ANSWERED_KEY_PREFIX}vpn-setup`)).toBe(today());
  });

  it("asks why after a no, with fixed reasons and no text box, and sends the one chosen", async () => {
    const user = userEvent.setup();
    render(<ArticleFeedback slug="vpn-setup" />);
    await user.click(within(widget()).getByRole("button", { name: "No" }));
    expect(submitArticleFeedback).not.toHaveBeenCalled();

    // HeroUI's RadioGroup: focus goes to the first reason, which is read with the group's question.
    const reasons = within(widget()).getByRole("radiogroup", { name: /What went wrong/ });
    expect(document.activeElement).toBe(within(reasons).getAllByRole("radio")[0]);
    expect((document.activeElement as HTMLInputElement).checked).toBe(false);
    expect(within(reasons).getAllByRole("radio").map((radio) => radio.closest("label")?.textContent)).toEqual([
      "The information is out of date",
      "The steps didn’t work",
      "It was hard to follow",
      "It wasn’t what I needed",
    ]);
    expect(widget().querySelector("textarea, input[type=text]")).toBeNull();

    await user.click(within(reasons).getByRole("radio", { name: "It was hard to follow" }));
    await user.click(within(reasons).getByRole("radio", { name: "The steps didn’t work" }));
    await user.click(within(widget()).getByRole("button", { name: "Send feedback" }));
    expect(submitArticleFeedback).toHaveBeenCalledWith({ slug: "vpn-setup", helpful: false, reason: "steps_failed" });
    expect(document.activeElement?.textContent).toBe("Thank you. Your feedback helps us improve this guide.");
  });

  it("can send a no without a reason, or go back with focus on No", async () => {
    const user = userEvent.setup();
    render(<ArticleFeedback slug="vpn-setup" />);
    await user.click(within(widget()).getByRole("button", { name: "No" }));
    await user.click(within(widget()).getByRole("button", { name: "Cancel" }));
    expect(within(widget()).getByRole("button", { name: "Yes" })).toBeTruthy();
    expect(document.activeElement).toBe(within(widget()).getByRole("button", { name: "No" }));

    await user.click(within(widget()).getByRole("button", { name: "No" }));
    await user.click(within(widget()).getByRole("button", { name: "Send feedback" }));
    expect(submitArticleFeedback).toHaveBeenCalledWith({ slug: "vpn-setup", helpful: false, reason: null });
  });

  it("shows the thank-you instead of the buttons when this browser already answered today", () => {
    localStorage.setItem(`${ANSWERED_KEY_PREFIX}vpn-setup`, today());
    render(<ArticleFeedback slug="vpn-setup" />);
    const thanks = within(widget()).getByText("You already answered for this guide today. Thank you.");
    expect(within(widget()).queryByRole("button")).toBeNull();
    // Shown on load, so it neither takes focus nor is announced.
    expect(document.activeElement).toBe(document.body);
    expect(thanks.closest("[role=status], [role=alert], [aria-live]")).toBeNull();
  });

  it("keeps an evening's answer for the rest of the Connecticut day, as the server counts it", () => {
    // 10:30 PM in Connecticut on Dec 24, already Dec 25 in UTC.
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-12-25T03:30:00Z"));
      localStorage.setItem(`${ANSWERED_KEY_PREFIX}vpn-setup`, "2026-12-24");
      render(<ArticleFeedback slug="vpn-setup" />);
      expect(within(widget()).getByText("You already answered for this guide today. Thank you.")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("moves focus to the thank-you when another tab's answer replaces the buttons it was on", async () => {
    const user = userEvent.setup();
    render(<ArticleFeedback slug="vpn-setup" />);
    await user.tab();
    expect(document.activeElement).toBe(within(widget()).getByRole("button", { name: "Yes" }));
    answerInAnotherTab("vpn-setup");
    expect(within(widget()).queryByRole("button")).toBeNull();
    expect(document.activeElement).toBe(within(widget()).getByText("You already answered for this guide today. Thank you."));
  });

  it("leaves focus alone when another tab answers while focus is elsewhere", () => {
    render(<><button type="button">Elsewhere</button><ArticleFeedback slug="vpn-setup" /></>);
    const elsewhere = screen.getByRole("button", { name: "Elsewhere" });
    elsewhere.focus();
    answerInAnotherTab("vpn-setup");
    expect(within(widget()).getByText("You already answered for this guide today. Thank you.")).toBeTruthy();
    expect(document.activeElement).toBe(elsewhere);
  });

  it("keeps the reasons, and the choice made, when another tab answers meanwhile", async () => {
    const user = userEvent.setup();
    render(<ArticleFeedback slug="vpn-setup" />);
    await user.click(within(widget()).getByRole("button", { name: "No" }));
    const reasons = within(widget()).getByRole("radiogroup", { name: /What went wrong/ });
    await user.click(within(reasons).getByRole("radio", { name: "It was hard to follow" }));
    answerInAnotherTab("vpn-setup");

    const radio = within(widget()).getByRole("radio", { name: "It was hard to follow" });
    expect(radio).toHaveProperty("checked", true);
    expect(document.activeElement).toBe(radio);
    await user.click(within(widget()).getByRole("button", { name: "Send feedback" }));
    expect(submitArticleFeedback).toHaveBeenCalledWith({ slug: "vpn-setup", helpful: false, reason: "hard_to_follow" });
    expect(document.activeElement?.textContent).toBe("Thank you. Your feedback helps us improve this guide.");
  });

  it("puts focus on the thank-you after Cancel if another tab answered meanwhile", async () => {
    const user = userEvent.setup();
    render(<ArticleFeedback slug="vpn-setup" />);
    await user.click(within(widget()).getByRole("button", { name: "No" }));
    answerInAnotherTab("vpn-setup");
    await user.click(within(widget()).getByRole("button", { name: "Cancel" }));
    expect(document.activeElement).toBe(within(widget()).getByText("You already answered for this guide today. Thank you."));
  });

  it("keeps its own thank-you when another tab answers afterwards", async () => {
    const user = userEvent.setup();
    render(<ArticleFeedback slug="vpn-setup" />);
    await user.click(within(widget()).getByRole("button", { name: "Yes" }));
    const thanks = within(widget()).getByText("Thank you for your feedback.");
    answerInAnotherTab("vpn-setup");
    expect(within(widget()).getByText("Thank you for your feedback.")).toBe(thanks);
    expect(document.activeElement).toBe(thanks);
  });

  it("ignores storage changes for other articles, but rereads after storage is cleared", async () => {
    const user = userEvent.setup();
    render(<ArticleFeedback slug="vpn-setup" />);
    await user.tab();
    const yes = within(widget()).getByRole("button", { name: "Yes" });
    const getItem = vi.spyOn(Storage.prototype, "getItem");
    try {
      localStorage.setItem(`${ANSWERED_KEY_PREFIX}wifi`, today());
      act(() => { window.dispatchEvent(new StorageEvent("storage", { key: `${ANSWERED_KEY_PREFIX}wifi`, newValue: today() })); });
      expect(getItem).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(yes);

      // Another tab cleared storage and this article's answer was then stored again; the browser
      // reports the clear with no key.
      localStorage.setItem(`${ANSWERED_KEY_PREFIX}vpn-setup`, today());
      act(() => { window.dispatchEvent(new StorageEvent("storage", { key: null })); });
      expect(getItem).toHaveBeenCalled();
      expect(document.activeElement).toBe(within(widget()).getByText("You already answered for this guide today. Thank you."));
    } finally {
      getItem.mockRestore();
    }
  });

  it("asks again for an answer from an earlier day or for another article", () => {
    localStorage.setItem(`${ANSWERED_KEY_PREFIX}vpn-setup`, "2000-01-01");
    localStorage.setItem(`${ANSWERED_KEY_PREFIX}wifi`, today());
    render(<ArticleFeedback slug="vpn-setup" />);
    expect(within(widget()).getByRole("button", { name: "Yes" })).toBeTruthy();
  });

  it("renders the buttons on the server, so hydration matches before the stored answer is read", async () => {
    localStorage.setItem(`${ANSWERED_KEY_PREFIX}vpn-setup`, today());
    const { renderToString } = await import("react-dom/server");
    const html = renderToString(<ArticleFeedback slug="vpn-setup" />);
    expect(html).toContain(" Yes</button>");
    expect(html).not.toContain("You already answered");
  });

  it("still asks and records an answer when the browser's storage refuses access", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    const user = userEvent.setup();
    render(<ArticleFeedback slug="vpn-setup" />);
    await user.click(within(widget()).getByRole("button", { name: "Yes" }));
    expect(submitArticleFeedback).toHaveBeenCalledOnce();
    expect(within(widget()).getByText("Thank you for your feedback.")).toBeTruthy();
  });

  it("doesn't remember an answer that couldn't be sent", async () => {
    vi.mocked(submitArticleFeedback).mockResolvedValue({ status: "error" });
    const user = userEvent.setup();
    render(<ArticleFeedback slug="vpn-setup" />);
    await user.click(within(widget()).getByRole("button", { name: "Yes" }));
    expect(localStorage.getItem(`${ANSWERED_KEY_PREFIX}vpn-setup`)).toBeNull();
  });

  it("keeps the buttons for a retry when sending fails or the request throws", async () => {
    vi.mocked(submitArticleFeedback).mockResolvedValueOnce({ status: "error" }).mockRejectedValueOnce(new Error("offline"));
    const user = userEvent.setup();
    render(<ArticleFeedback slug="vpn-setup" />);

    await user.click(within(widget()).getByRole("button", { name: "Yes" }));
    expect(within(widget()).getByRole("status").textContent).toBe("Your answer couldn’t be sent. Try again.");
    await user.click(within(widget()).getByRole("button", { name: "Yes" }));
    expect(within(widget()).getByRole("status").textContent).toBe("Your answer couldn’t be sent. Try again.");
    await user.click(within(widget()).getByRole("button", { name: "Yes" }));
    expect(within(widget()).getByRole("status").textContent).toBe("");
    expect(within(widget()).getByText("Thank you for your feedback.")).toBeTruthy();
  });

  it("has no axe violations while asking, while choosing a reason, and after answering", async () => {
    const user = userEvent.setup();
    const { container } = render(<ArticleFeedback slug="vpn-setup" />);
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(widget()).getByRole("button", { name: "No" }));
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(widget()).getByRole("button", { name: "Send feedback" }));
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("ArticleFeedbackReport", () => {
  const summary = (fields: Partial<ArticleFeedbackSummary> & Pick<ArticleFeedbackSummary, "slug">): ArticleFeedbackSummary => ({
    title: fields.slug.toUpperCase(),
    published: true,
    helpful: 4,
    notHelpful: 6,
    total: 10,
    readers: 5,
    helpfulPercent: 40,
    reasons: { outdated: 2, steps_failed: 0, hard_to_follow: 0, not_what_i_needed: 0 },
    ...fields,
  });

  it("shows how many reader-days the answers came from", () => {
    const article = summary({ slug: "vpn" });
    const views = new Map([["vpn", { total: 1234, recent: 56 }]]);
    render(<ArticleFeedbackReport views={views} feedback={{ articles: [article, summary({ slug: "wifi", readers: 1, total: 1, helpful: 1, notHelpful: 0, helpfulPercent: 100 })], leastHelpful: [article] }} />);
    const least = screen.getByRole("table", { name: "Least helpful articles" });
    expect(within(least).getByText("4 of 10 answers from 5 reader-days")).toBeTruthy();
    expect(within(least).getByRole("columnheader", { name: "Views" })).toBeTruthy();
    expect(within(within(least).getByRole("row", { name: /VPN/ }).querySelector("[data-label=Views]")!).getByText("1,234")).toBeTruthy();
    const all = screen.getByRole("table", { name: "Reader feedback by article" });
    expect(within(all).getByRole("columnheader", { name: "Reader-days" })).toBeTruthy();
    // An article with no views in the period shows 0.
    const wifi = within(all).getByRole("row", { name: /WIFI/ });
    expect(within(wifi).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["100%", "1", "0", "1", "0"]);
  });

  it("says when the view counts couldn't be loaded, and keeps the answers", () => {
    render(<ArticleFeedbackReport views={null} feedback={{ articles: [summary({ slug: "wifi" })], leastHelpful: [] }} />);
    const wifi = within(screen.getByRole("table", { name: "Reader feedback by article" })).getByRole("row", { name: /WIFI/ });
    expect(within(wifi).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["40%", "4", "6", "5", "Not available"]);
  });

  it("explains that the least helpful list needs answers on enough reader-days", () => {
    render(<ArticleFeedbackReport views={new Map()} feedback={{ articles: [summary({ slug: "vpn", readers: 1 })], leastHelpful: [] }} />);
    expect(screen.getByText("No article has answers on at least 5 reader-days including a “No” yet.")).toBeTruthy();
    // Reader-days aren't people, and the report says so.
    const intro = screen.getByText(/Reader-days are the network addresses that answered each day/);
    expect(intro.textContent).toMatch(/same address answering on three days counts three\s+times/);
    expect(intro.textContent).toMatch(/stops one address from listing an article in a single\s+day/);
    expect(intro.textContent).toMatch(/not proof that 5 different people found it\s+unhelpful/);
  });
});
