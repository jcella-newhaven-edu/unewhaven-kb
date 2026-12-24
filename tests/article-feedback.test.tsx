import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ArticleFeedback, { ANSWERED_KEY_PREFIX } from "@/components/ArticleFeedback";
import { submitArticleFeedback } from "@/app/articles/feedback-actions";
import { axeViolations } from "./axe";

vi.mock("@/app/articles/feedback-actions", () => ({ submitArticleFeedback: vi.fn() }));

function widget() {
  return screen.getByRole("region", { name: "Was this article helpful?" });
}

const today = () => new Date().toISOString().slice(0, 10);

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

    const reasons = within(widget()).getByRole("group", { name: /What went wrong/ });
    expect(document.activeElement).toBe(reasons);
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
    expect(document.activeElement?.textContent).toBe("Thank you. Your feedback helps us improve this article.");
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
    const thanks = within(widget()).getByText("You already answered for this article today. Thank you.");
    expect(within(widget()).queryByRole("button")).toBeNull();
    // Shown on load, so it neither takes focus nor is announced.
    expect(document.activeElement).toBe(document.body);
    expect(thanks.closest("[role=status], [role=alert], [aria-live]")).toBeNull();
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
