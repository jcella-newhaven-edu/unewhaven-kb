import { act, render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import LiveSiteAlerts, { ALERT_REFRESH_INTERVAL_MS } from "@/components/LiveSiteAlerts";
import SiteAlertBanner from "@/components/SiteAlertBanner";
import SiteAlerts from "@/components/SiteAlerts";
import { AdminFrame } from "@/app/admin/shell";
import { getUpcomingSiteAlerts } from "@/lib/data/site-alerts";
import { log } from "@/lib/log";
import { bannerAlerts, parseBannerAlerts, type BannerAlert, type SiteAlert } from "@/lib/site-alerts";
import { resetThrottledLogs } from "@/lib/throttled-log";
import { axeViolations } from "./axe";

const navigation = vi.hoisted(() => ({ pathname: "/", search: "" }));

vi.mock("@/lib/data/site-alerts", () => ({ getUpcomingSiteAlerts: vi.fn() }));
vi.mock("@/lib/log", () => ({ log: vi.fn() }));
vi.mock("next/server", () => ({ connection: vi.fn(async () => undefined) }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  usePathname: () => navigation.pathname,
  useSearchParams: () => new URLSearchParams(navigation.search),
}));
vi.mock("@/lib/admin/auth", () => ({ getAdminSession: vi.fn(), isAdminAuthConfigured: vi.fn() }));
vi.mock("@/app/admin/version", () => ({ AdminVersion: () => null }));

const now = new Date("2026-12-24T15:00:00Z");

function alert(fields: Partial<SiteAlert> & Pick<SiteAlert, "id">): SiteAlert {
  return {
    severity: "info",
    message: `Message ${fields.id}`,
    linkUrl: null,
    linkText: null,
    startsAt: new Date("2026-12-24T14:00:00Z"),
    endsAt: new Date("2026-12-24T16:00:00Z"),
    ...fields,
  };
}

function banner() {
  return screen.getByRole("region", { name: "Service alerts" });
}

describe("SiteAlertBanner", () => {
  it("renders nothing without an active alert", () => {
    const { container } = render(
      <SiteAlertBanner
        alerts={bannerAlerts([
          alert({ id: "later", startsAt: new Date("2026-12-24T15:00:01Z") }),
          alert({ id: "over", endsAt: now }),
        ], now)}
      />,
    );
    expect(container.innerHTML).toBe("");
  });

  it("announces only an outage as an alert, and labels each severity in text", () => {
    render(
      <SiteAlertBanner
        alerts={bannerAlerts([
          alert({ id: "notice", severity: "info", message: "Planned maintenance tonight." }),
          alert({ id: "outage", severity: "outage", message: "Email is down." }),
          alert({ id: "warning", severity: "warning", message: "VPN is slow." }),
        ], now)}
      />,
    );
    const outage = within(banner()).getByRole("alert");
    expect(outage.textContent).toBe("Outage: Email is down.");
    expect(within(banner()).getAllByRole("status").map((entry) => entry.textContent)).toEqual([
      "Warning: VPN is slow.",
      "Notice: Planned maintenance tonight.",
    ]);
    // Most severe first.
    expect(Array.from(banner().children).map((entry) => entry.getAttribute("data-severity"))).toEqual(["outage", "warning", "info"]);
  });

  it("shows at most three alerts", () => {
    render(<SiteAlertBanner alerts={bannerAlerts(["a", "b", "c", "d"].map((id) => alert({ id })), now)} />);
    expect(banner().children).toHaveLength(3);
  });

  it("shows the message as plain text, never as HTML", () => {
    render(<SiteAlertBanner alerts={bannerAlerts([alert({ id: "x", message: "<img src=x onerror=alert(1)> <b>bold</b>" })], now)} />);
    expect(banner().querySelector("img, b")).toBeNull();
    expect(banner().textContent).toContain("<img src=x onerror=alert(1)> <b>bold</b>");
  });

  it("links to the alert's https address with its text, or a default", () => {
    render(
      <SiteAlertBanner
        alerts={bannerAlerts([
          alert({ id: "a", severity: "outage", linkUrl: "https://status.example.edu/", linkText: "Status page" }),
          alert({ id: "b", linkUrl: "https://status.example.edu/b" }),
        ], now)}
      />,
    );
    expect(within(banner()).getByRole("link", { name: "Status page" })).toHaveProperty("href", "https://status.example.edu/");
    expect(within(banner()).getByRole("link", { name: "More information" })).toHaveProperty("href", "https://status.example.edu/b");
  });

  it("has no axe violations", async () => {
    const { container } = render(
      <SiteAlertBanner
        alerts={bannerAlerts([
          alert({ id: "a", severity: "outage", linkUrl: "https://status.example.edu/" }),
          alert({ id: "b", severity: "warning" }),
          alert({ id: "c", severity: "info" }),
        ], now)}
      />,
    );
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("SiteAlerts", () => {
  beforeEach(() => {
    vi.mocked(getUpcomingSiteAlerts).mockReset();
    vi.mocked(log).mockReset();
    resetThrottledLogs();
    navigation.pathname = "/";
  });

  it("shows the alerts active at request time", async () => {
    vi.mocked(getUpcomingSiteAlerts).mockResolvedValue({
      ok: true,
      alerts: [
        alert({ id: "now", startsAt: new Date(Date.now() - 60_000), endsAt: new Date(Date.now() + 60_000), message: "Showing" }),
        alert({ id: "soon", startsAt: new Date(Date.now() + 60_000), endsAt: new Date(Date.now() + 120_000), message: "Scheduled" }),
      ],
    });
    render(await SiteAlerts());
    expect(banner().textContent).toBe("Notice: Showing");
  });

  it("shows no banner, and logs nothing more itself, when the alerts couldn't be read", async () => {
    // getUpcomingSiteAlerts() logs the failure where it happens.
    vi.mocked(getUpcomingSiteAlerts).mockResolvedValue({ ok: false });
    const { container } = render(await SiteAlerts());
    expect(container.innerHTML).toBe("");
    expect(log).not.toHaveBeenCalled();
  });

  it("shows no banner and logs at most once a minute if reading the alerts throws anyway", async () => {
    vi.mocked(getUpcomingSiteAlerts).mockRejectedValue(new Error("connection refused"));
    const { container } = render(await SiteAlerts());
    expect(container.innerHTML).toBe("");
    render(await SiteAlerts());
    expect(log).toHaveBeenCalledExactlyOnceWith("error", "Service alerts could not be shown.", { error: expect.any(Error) });
  });

  it("leaves out a link the server-side check refuses, keeping the alert", async () => {
    vi.mocked(getUpcomingSiteAlerts).mockResolvedValue({
      ok: true,
      alerts: [
        alert({
          id: "odd-link",
          startsAt: new Date(Date.now() - 60_000),
          endsAt: new Date(Date.now() + 60_000),
          message: "Showing",
          // The table only checks the prefix, so this can be stored.
          linkUrl: "https://user:secret@status.example.edu/",
          linkText: "Status",
        }),
      ],
    });
    render(await SiteAlerts());
    expect(banner().textContent).toBe("Notice: Showing");
    expect(within(banner()).queryByRole("link")).toBeNull();
  });

  it("lets Next.js handle its own control-flow errors", async () => {
    const { notFound } = await import("next/navigation");
    vi.mocked(getUpcomingSiteAlerts).mockImplementation(async () => notFound());
    await expect(SiteAlerts()).rejects.toThrow();
    expect(log).not.toHaveBeenCalled();
  });
});

describe("bannerAlerts and parseBannerAlerts", () => {
  it("keep only the banner's fields", () => {
    const [shown] = bannerAlerts([{ ...alert({ id: "a" }), createdBy: "admin" } as SiteAlert], now);
    expect(shown).toEqual({ id: "a", severity: "info", message: "Message a", linkUrl: null, linkText: null });
    expect(parseBannerAlerts({ alerts: [{ ...shown, createdBy: "admin" }] })).toEqual([shown]);
  });

  it.each([
    ["a link without https", "http://status.example.edu/"],
    ["a link with a user name", "https://admin:secret@status.example.edu/"],
    ["a link that isn't an address", "https://exa mple.edu/"],
    ["a script link", "javascript:alert(1)"],
  ])("bannerAlerts drops %s and its text, keeping the alert", (_name, linkUrl) => {
    expect(bannerAlerts([alert({ id: "a", linkUrl, linkText: "Status" })], now))
      .toEqual([{ id: "a", severity: "info", message: "Message a", linkUrl: null, linkText: null }]);
  });

  it("bannerAlerts sends a valid link in normalized form, as the admin form saves it", () => {
    expect(bannerAlerts([alert({ id: "a", linkUrl: "https://Status.Example.edu", linkText: "Status" })], now))
      .toEqual([{ id: "a", severity: "info", message: "Message a", linkUrl: "https://status.example.edu/", linkText: "Status" }]);
  });

  it.each([
    ["no body", null],
    ["no list", {}],
    ["a list that isn't one", { alerts: "outage" }],
    ["more than three alerts", { alerts: ["a", "b", "c", "d"].map((id) => ({ id, severity: "info", message: id, linkUrl: null, linkText: null })) }],
  ])("parseBannerAlerts refuses %s", (_name, body) => {
    expect(parseBannerAlerts(body)).toBeNull();
  });

  it.each([
    ["an unknown severity", { id: "a", severity: "critical", message: "x", linkUrl: null, linkText: null }],
    ["a script link", { id: "a", severity: "info", message: "x", linkUrl: "javascript:alert(1)", linkText: null }],
    ["a missing message", { id: "a", severity: "info", linkUrl: null, linkText: null }],
    ["something that isn't an alert", "outage"],
  ])("parseBannerAlerts drops only an entry with %s", (_name, entry) => {
    const valid = { id: "b", severity: "warning", message: "VPN is slow.", linkUrl: null, linkText: null };
    expect(parseBannerAlerts({ alerts: [entry, valid] })).toEqual([valid]);
  });
});

describe("LiveSiteAlerts", () => {
  const outage: BannerAlert = { id: "outage", severity: "outage", message: "Email is down.", linkUrl: null, linkText: null };
  const notice: BannerAlert = { id: "notice", severity: "info", message: "Maintenance tonight.", linkUrl: null, linkText: null };
  let clock = 0;

  function respondWith(...bodies: (BannerAlert[] | Error | number)[]) {
    const fetch = vi.fn();
    for (const body of bodies) {
      if (body instanceof Error) fetch.mockRejectedValueOnce(body);
      else if (typeof body === "number") fetch.mockResolvedValueOnce(Response.json({ error: "x" }, { status: body }));
      else fetch.mockResolvedValueOnce(Response.json({ alerts: body }));
    }
    vi.stubGlobal("fetch", fetch);
    return fetch;
  }

  async function navigate(pathname: string, rerender: (ui: ReactElement) => void, initialAlerts: BannerAlert[]) {
    navigation.pathname = pathname;
    await act(async () => rerender(<LiveSiteAlerts initialAlerts={initialAlerts} />));
  }

  function setVisibility(state: DocumentVisibilityState) {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  }

  async function becomeVisible() {
    setVisibility("hidden");
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    setVisibility("visible");
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
  }

  function shownMessages() {
    return screen.queryByRole("region", { name: "Service alerts" })?.textContent ?? "";
  }

  beforeEach(() => {
    navigation.pathname = "/";
    navigation.search = "";
    clock = Date.parse("2026-12-24T15:00:00Z");
    vi.spyOn(Date, "now").mockImplementation(() => clock);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows the server's alerts first, without asking again on load", () => {
    const fetch = respondWith();
    render(<LiveSiteAlerts initialAlerts={[outage]} />);
    expect(shownMessages()).toBe("Outage: Email is down.");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("checks again after a client-side navigation, at most once every 30 seconds", async () => {
    const fetch = respondWith([], [notice]);
    const { rerender } = render(<LiveSiteAlerts initialAlerts={[outage]} />);

    await navigate("/articles/vpn", rerender, [outage]);
    expect(fetch).not.toHaveBeenCalled();

    clock += ALERT_REFRESH_INTERVAL_MS;
    await navigate("/topics/accounts", rerender, [outage]);
    expect(fetch).toHaveBeenCalledWith("/api/site-alerts", expect.objectContaining({ cache: "no-store" }));
    expect(shownMessages()).toBe("");

    clock += 1000;
    await navigate("/search", rerender, [outage]);
    expect(fetch).toHaveBeenCalledTimes(1);

    clock += ALERT_REFRESH_INTERVAL_MS;
    await navigate("/", rerender, [outage]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(shownMessages()).toBe("Notice: Maintenance tonight.");
  });

  it("checks after a change to the query string alone", async () => {
    const fetch = respondWith([notice]);
    const { rerender } = render(<LiveSiteAlerts initialAlerts={[outage]} />);
    clock += ALERT_REFRESH_INTERVAL_MS;
    navigation.search = "q=vpn";
    await act(async () => rerender(<LiveSiteAlerts initialAlerts={[outage]} />));
    expect(fetch).toHaveBeenCalledOnce();
    expect(shownMessages()).toBe("Notice: Maintenance tonight.");

    // Rendering again with the same page and query doesn't check.
    clock += ALERT_REFRESH_INTERVAL_MS;
    await act(async () => rerender(<LiveSiteAlerts initialAlerts={[outage]} />));
    expect(fetch).toHaveBeenCalledOnce();
  });

  describe("a check asked for within 30 seconds of the last", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], now: clock });
    });

    async function advance(ms: number) {
      await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
    }

    it("runs once, when the 30 seconds are up, so an ended alert comes down", async () => {
      const fetch = respondWith([], []);
      const { rerender } = render(<LiveSiteAlerts initialAlerts={[outage]} />);
      await advance(10_000);
      await navigate("/articles/vpn", rerender, [outage]);
      await navigate("/topics/accounts", rerender, [outage]);
      await becomeVisible();
      expect(fetch).not.toHaveBeenCalled();

      await advance(ALERT_REFRESH_INTERVAL_MS - 10_000 - 1);
      expect(fetch).not.toHaveBeenCalled();
      await advance(1);
      expect(fetch).toHaveBeenCalledOnce();
      expect(shownMessages()).toBe("");

      // Nothing else was waiting.
      await advance(5 * ALERT_REFRESH_INTERVAL_MS);
      expect(fetch).toHaveBeenCalledOnce();
    });

    it("is replaced by a check that runs first", async () => {
      const fetch = respondWith([notice], [notice]);
      const { rerender } = render(<LiveSiteAlerts initialAlerts={[outage]} />);
      await advance(10_000);
      await navigate("/articles/vpn", rerender, [outage]);
      await advance(ALERT_REFRESH_INTERVAL_MS - 10_000);
      expect(fetch).toHaveBeenCalledOnce();

      // A navigation after the interval checks at once and leaves nothing waiting.
      await advance(ALERT_REFRESH_INTERVAL_MS);
      await navigate("/search", rerender, [outage]);
      expect(fetch).toHaveBeenCalledTimes(2);
      await advance(5 * ALERT_REFRESH_INTERVAL_MS);
      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it("is cancelled when the banner goes away", async () => {
      const fetch = respondWith([]);
      const { rerender, unmount } = render(<LiveSiteAlerts initialAlerts={[outage]} />);
      await navigate("/articles/vpn", rerender, [outage]);
      unmount();
      await advance(5 * ALERT_REFRESH_INTERVAL_MS);
      expect(fetch).not.toHaveBeenCalled();
    });
  });

  it("checks again when the tab becomes visible, with the same limit", async () => {
    const fetch = respondWith([outage, notice]);
    render(<LiveSiteAlerts initialAlerts={[]} />);
    await becomeVisible();
    expect(fetch).not.toHaveBeenCalled();

    clock += ALERT_REFRESH_INTERVAL_MS;
    await becomeVisible();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(within(screen.getByRole("region", { name: "Service alerts" })).getByRole("alert").textContent).toBe("Outage: Email is down.");
    expect(shownMessages()).toBe("Outage: Email is down.Notice: Maintenance tonight.");
  });

  it("keeps the alerts it has when a check fails or returns something else", async () => {
    const fetch = respondWith(new Error("offline"), 503);
    vi.stubGlobal("fetch", fetch);
    // An invalid entry is dropped and the rest still count.
    fetch.mockResolvedValueOnce(Response.json({ alerts: [outage, { id: "x", severity: "info", message: "x", linkUrl: "javascript:alert(1)", linkText: null }] }));
    fetch.mockResolvedValueOnce(new Response("<html>", { headers: { "Content-Type": "text/html" } }));
    const { rerender } = render(<LiveSiteAlerts initialAlerts={[outage]} />);
    for (const pathname of ["/a", "/b", "/c", "/d"]) {
      clock += ALERT_REFRESH_INTERVAL_MS;
      await navigate(pathname, rerender, [outage]);
      expect(shownMessages()).toBe("Outage: Email is down.");
    }
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("leaves an unchanged outage in place, so it isn't announced again", async () => {
    respondWith([outage]);
    const { rerender } = render(<LiveSiteAlerts initialAlerts={[outage]} />);
    const before = screen.getByRole("alert");
    clock += ALERT_REFRESH_INTERVAL_MS;
    await navigate("/articles/vpn", rerender, [outage]);
    expect(screen.getByRole("alert")).toBe(before);
  });

  it("uses a newer server render of the alerts", async () => {
    respondWith();
    const { rerender } = render(<LiveSiteAlerts initialAlerts={[outage]} />);
    await act(async () => rerender(<LiveSiteAlerts initialAlerts={[notice]} />));
    expect(shownMessages()).toBe("Notice: Maintenance tonight.");
  });
});

describe("admin navigation", () => {
  const navigation = () => screen.getByRole("navigation", { name: "Administration" });

  it("shows Service alerts to administrators only", () => {
    const { unmount } = render(
      <AdminFrame section="articles" session={{ id: "a", displayName: "Admin", email: null, role: "admin" }}>Articles</AdminFrame>,
    );
    expect(within(navigation()).getByRole("link", { name: "Service alerts" }).getAttribute("href")).toBe("/admin/alerts");
    unmount();

    render(<AdminFrame section="articles" session={{ id: "e", displayName: "Student editor", email: null, role: "editor" }}>Articles</AdminFrame>);
    expect(within(navigation()).queryByRole("link", { name: "Service alerts" })).toBeNull();
    expect(within(navigation()).getByRole("link", { name: "Articles" })).toBeTruthy();
  });
});
