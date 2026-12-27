import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ClearNoticeQuery } from "@/app/admin/clear-notice-query";

// The router's view of the query string: the address as it is when the component renders.
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

describe("ClearNoticeQuery", () => {
  it("takes the notice out of the address and keeps the rest, so a reload doesn't show it again", () => {
    window.history.replaceState(null, "", "/admin?status=draft&trashed=1&reviewed=1#list");
    render(<ClearNoticeQuery names={["trashed", "reviewed"]} />);
    expect(`${location.pathname}${location.search}${location.hash}`).toBe("/admin?status=draft#list");
  });

  it("leaves an address without a notice alone", () => {
    window.history.replaceState(null, "", "/admin/alerts?sort=title");
    const replaceState = vi.spyOn(window.history, "replaceState");
    render(<ClearNoticeQuery names={["saved"]} />);
    expect(replaceState).not.toHaveBeenCalled();
    expect(location.search).toBe("?sort=title");
  });

  it("clears a notice from a save that redirects back to the same page", () => {
    window.history.replaceState(null, "", "/admin/topics/vpn");
    const { rerender } = render(<ClearNoticeQuery names={["saved"]} />);
    // The server action's redirect changes the address and re-renders the mounted page.
    window.history.replaceState(null, "", "/admin/topics/vpn?saved=1");
    act(() => rerender(<ClearNoticeQuery names={["saved"]} />));
    expect(`${location.pathname}${location.search}`).toBe("/admin/topics/vpn");
  });
});
