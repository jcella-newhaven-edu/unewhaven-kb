import { act, render } from "@testing-library/react";
import { Activity, StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ArticleViewBeacon, { ARTICLE_VIEWS_ENDPOINT } from "@/components/ArticleViewBeacon";

// The router's bfcacheId: new for each link or page load, the same for Back and Forward.
const router = vi.hoisted(() => ({ bfcacheId: "_b_1_" }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const sendBeacon = vi.fn<(url: string, body?: BodyInit | null) => boolean>(() => true);
const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
let visibility: DocumentVisibilityState = "visible";

function setVisibility(state: DocumentVisibilityState) {
  visibility = state;
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  router.bfcacheId = "_b_1_";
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

  // Next.js keeps recent pages alive in React's <Activity> and restores them, this component
  // included, on links as well as on Back and Forward.
  function Route({ shown, bfcacheId }: { shown: boolean; bfcacheId: string }) {
    router.bfcacheId = bfcacheId;
    return (
      <Activity mode={shown ? "visible" : "hidden"}>
        <ArticleViewBeacon key="vpn" slug="vpn" />
      </Activity>
    );
  }

  it("counts again when a link returns to an article Next.js kept alive", () => {
    const { rerender } = render(<Route shown bfcacheId="_b_1_" />);
    // The reader follows a link to another page, then a link back: the page is restored with a
    // new bfcacheId, so it's a new visit.
    rerender(<Route shown={false} bfcacheId="_b_1_" />);
    rerender(<Route shown bfcacheId="_b_2_" />);
    expect(sendBeacon).toHaveBeenCalledTimes(2);
    expect(sendBeacon).toHaveBeenLastCalledWith(ARTICLE_VIEWS_ENDPOINT, JSON.stringify({ slug: "vpn" }));
  });

  it("doesn't count again when Back or Forward restores the article", () => {
    const { rerender } = render(<Route shown bfcacheId="_b_1_" />);
    rerender(<Route shown={false} bfcacheId="_b_1_" />);
    rerender(<Route shown bfcacheId="_b_1_" />);
    expect(sendBeacon).toHaveBeenCalledTimes(1);
  });

  it("counts an article first shown when Back restores it, if it wasn't shown before", () => {
    visibility = "hidden";
    const { rerender } = render(<Route shown bfcacheId="_b_1_" />);
    rerender(<Route shown={false} bfcacheId="_b_1_" />);
    visibility = "visible";
    rerender(<Route shown bfcacheId="_b_1_" />);
    expect(sendBeacon).toHaveBeenCalledTimes(1);
  });

  it("sends once per visit under React's development double effects after a restore", () => {
    const route = (shown: boolean, bfcacheId: string) => <StrictMode><Route shown={shown} bfcacheId={bfcacheId} /></StrictMode>;
    const { rerender } = render(route(true, "_b_1_"));
    rerender(route(false, "_b_1_"));
    rerender(route(true, "_b_2_"));
    expect(sendBeacon).toHaveBeenCalledTimes(2);
  });
});
