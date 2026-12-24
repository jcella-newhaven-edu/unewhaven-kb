import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ArticleFeedback from "@/components/ArticleFeedback";
import { submitArticleFeedback } from "@/app/articles/feedback-actions";
import { axeViolations } from "./axe";

vi.mock("@/app/articles/feedback-actions", () => ({ submitArticleFeedback: vi.fn() }));

function widget() {
  return screen.getByRole("region", { name: "Was this article helpful?" });
}

beforeEach(() => {
  vi.mocked(submitArticleFeedback).mockReset();
  vi.mocked(submitArticleFeedback).mockResolvedValue({ status: "recorded" });
});

describe("ArticleFeedback", () => {
  it("sends a yes and thanks the visitor in a live region that takes focus", async () => {
    const user = userEvent.setup();
    render(<ArticleFeedback slug="vpn-setup" />);
    const status = within(widget()).getByRole("status");
    expect(status.textContent).toBe("");

    await user.click(within(widget()).getByRole("button", { name: "Yes" }));
    expect(submitArticleFeedback).toHaveBeenCalledWith({ slug: "vpn-setup", helpful: true, reason: null });
    expect(status.textContent).toBe("Thank you for your feedback.");
    expect(document.activeElement).toBe(status);
    expect(within(widget()).queryByRole("button")).toBeNull();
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
    expect(within(widget()).getByRole("status").textContent).toBe("Thank you. Your feedback helps us improve this article.");
  });

  it("can send a no without a reason, or go back", async () => {
    const user = userEvent.setup();
    render(<ArticleFeedback slug="vpn-setup" />);
    await user.click(within(widget()).getByRole("button", { name: "No" }));
    await user.click(within(widget()).getByRole("button", { name: "Cancel" }));
    expect(within(widget()).getByRole("button", { name: "Yes" })).toBeTruthy();

    await user.click(within(widget()).getByRole("button", { name: "No" }));
    await user.click(within(widget()).getByRole("button", { name: "Send feedback" }));
    expect(submitArticleFeedback).toHaveBeenCalledWith({ slug: "vpn-setup", helpful: false, reason: null });
  });

  it("says so when the visitor already answered today", async () => {
    vi.mocked(submitArticleFeedback).mockResolvedValue({ status: "duplicate" });
    const user = userEvent.setup();
    render(<ArticleFeedback slug="vpn-setup" />);
    await user.click(within(widget()).getByRole("button", { name: "Yes" }));
    expect(within(widget()).getByRole("status").textContent).toBe("You already answered for this article today. Thank you.");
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
    expect(within(widget()).getByRole("status").textContent).toBe("Thank you for your feedback.");
  });

  it("has no axe violations while asking and while choosing a reason", async () => {
    const user = userEvent.setup();
    const { container } = render(<ArticleFeedback slug="vpn-setup" />);
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(widget()).getByRole("button", { name: "No" }));
    expect(await axeViolations(container)).toEqual([]);
  });
});
