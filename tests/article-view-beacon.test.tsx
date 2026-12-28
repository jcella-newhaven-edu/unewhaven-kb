import { act, render } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ArticleViewBeacon, { ARTICLE_VIEWS_ENDPOINT } from "@/components/ArticleViewBeacon";

const sendBeacon = vi.fn<(url: string, body?: BodyInit | null) => boolean>(() => true);
const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
let visibility: DocumentVisibilityState = "visible";

function setVisibility(state: DocumentVisibilityState) {
  visibility = state;
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  visibility = "visible";
  sendBeacon.mockReset().mockReturnValue(true);
  fetchMock.mockClear();
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
  Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: sendBeacon });
  Object.defineProperty(navigator, "globalPrivacyControl", { configurable: true, value: undefined });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ArticleViewBeacon", () => {
  it("sends one beacon with the slug once the page is shown, and renders nothing", () => {
    const { container } = render(<ArticleViewBeacon slug="reset-password" />);
    expect(container.innerHTML).toBe("");
    expect(sendBeacon).toHaveBeenCalledTimes(1);
    expect(sendBeacon).toHaveBeenCalledWith(ARTICLE_VIEWS_ENDPOINT, JSON.stringify({ slug: "reset-password" }));
    // Coming back to the tab is the same page load.
    setVisibility("hidden");
    setVisibility("visible");
    expect(sendBeacon).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends once under React's development double effects", () => {
    render(<StrictMode><ArticleViewBeacon slug="reset-password" /></StrictMode>);
    expect(sendBeacon).toHaveBeenCalledTimes(1);
  });

  it("waits until a page opened in the background or prerendered is shown", () => {
    visibility = "hidden";
    render(<ArticleViewBeacon slug="reset-password" />);
    expect(sendBeacon).not.toHaveBeenCalled();
    act(() => setVisibility("visible"));
    expect(sendBeacon).toHaveBeenCalledTimes(1);
  });

  it("sends nothing for a page closed before it was shown", () => {
    visibility = "hidden";
    const { unmount } = render(<ArticleViewBeacon slug="reset-password" />);
    unmount();
    setVisibility("visible");
    expect(sendBeacon).not.toHaveBeenCalled();
  });

  it("falls back to a keepalive fetch when the browser won't queue a beacon or has none", () => {
    sendBeacon.mockReturnValue(false);
    render(<ArticleViewBeacon slug="reset-password" />);
    expect(fetchMock).toHaveBeenCalledWith(ARTICLE_VIEWS_ENDPOINT, {
      method: "POST",
      body: JSON.stringify({ slug: "reset-password" }),
      keepalive: true,
      credentials: "same-origin",
    });

    fetchMock.mockClear();
    Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: undefined });
    render(<ArticleViewBeacon slug="wifi" />);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("sends nothing when Global Privacy Control is on", () => {
    Object.defineProperty(navigator, "globalPrivacyControl", { configurable: true, value: true });
    render(<ArticleViewBeacon slug="reset-password" />);
    expect(sendBeacon).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("counts the next article after a client-side navigation", () => {
    const { rerender } = render(<ArticleViewBeacon key="vpn" slug="vpn" />);
    rerender(<ArticleViewBeacon key="wifi" slug="wifi" />);
    expect(sendBeacon.mock.calls.map(([, body]) => body)).toEqual([
      JSON.stringify({ slug: "vpn" }),
      JSON.stringify({ slug: "wifi" }),
    ]);
  });
});
