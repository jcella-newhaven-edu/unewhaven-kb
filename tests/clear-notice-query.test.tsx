import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SavedNotice, savedNotice } from "@/app/admin/admin-feedback";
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

describe("savedNotice and SavedNotice", () => {
  const messages = { created: "Alert posted.", updated: "Alert saved." };

  it("give the message for one of the page's own notices", () => {
    expect(savedNotice("created", messages)).toBe("Alert posted.");
    expect(savedNotice(undefined, messages)).toBeUndefined();
    expect(savedNotice(["created", "updated"], messages)).toBeUndefined();
    expect(savedNotice("unknown", messages)).toBeUndefined();
  });

  it.each(["__proto__", "toString", "constructor", "hasOwnProperty"])("ignore ?saved=%s, which an object inherits", (value) => {
    expect(savedNotice(value, messages)).toBeUndefined();
    window.history.replaceState(null, "", `/admin/alerts?saved=${value}`);
    const { container } = render(<SavedNotice value={value} messages={messages} />);
    expect(container.innerHTML).toBe("");
    expect(location.search).toBe("");
  });

  it("show a saved notice, then take it out of the address", () => {
    window.history.replaceState(null, "", "/admin/alerts?saved=updated");
    const { getByRole } = render(<SavedNotice value="updated" messages={messages} />);
    expect(getByRole("status").textContent).toContain("Alert saved.");
    expect(location.search).toBe("");
  });
});
