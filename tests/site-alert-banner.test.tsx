import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SiteAlertBanner from "@/components/SiteAlertBanner";
import SiteAlerts from "@/components/SiteAlerts";
import { AdminHeader } from "@/app/admin/shell";
import { getUpcomingSiteAlerts } from "@/lib/data/site-alerts";
import { log } from "@/lib/log";
import type { SiteAlert } from "@/lib/site-alerts";
import { axeViolations } from "./axe";

vi.mock("@/lib/data/site-alerts", () => ({ getUpcomingSiteAlerts: vi.fn() }));
vi.mock("@/lib/log", () => ({ log: vi.fn() }));
vi.mock("next/server", () => ({ connection: vi.fn(async () => undefined) }));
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
        now={now}
        alerts={[
          alert({ id: "later", startsAt: new Date("2026-12-24T15:00:01Z") }),
          alert({ id: "over", endsAt: now }),
        ]}
      />,
    );
    expect(container.innerHTML).toBe("");
  });

  it("announces only an outage as an alert, and labels each severity in text", () => {
    render(
      <SiteAlertBanner
        now={now}
        alerts={[
          alert({ id: "notice", severity: "info", message: "Planned maintenance tonight." }),
          alert({ id: "outage", severity: "outage", message: "Email is down." }),
          alert({ id: "warning", severity: "warning", message: "VPN is slow." }),
        ]}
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
    render(<SiteAlertBanner now={now} alerts={["a", "b", "c", "d"].map((id) => alert({ id }))} />);
    expect(banner().children).toHaveLength(3);
  });

  it("shows the message as plain text, never as HTML", () => {
    render(<SiteAlertBanner now={now} alerts={[alert({ id: "x", message: "<img src=x onerror=alert(1)> <b>bold</b>" })]} />);
    expect(banner().querySelector("img, b")).toBeNull();
    expect(banner().textContent).toContain("<img src=x onerror=alert(1)> <b>bold</b>");
  });

  it("links to the alert's https address with its text, or a default", () => {
    render(
      <SiteAlertBanner
        now={now}
        alerts={[
          alert({ id: "a", severity: "outage", linkUrl: "https://status.example.edu/", linkText: "Status page" }),
          alert({ id: "b", linkUrl: "https://status.example.edu/b" }),
        ]}
      />,
    );
    expect(within(banner()).getByRole("link", { name: "Status page" })).toHaveProperty("href", "https://status.example.edu/");
    expect(within(banner()).getByRole("link", { name: "More information" })).toHaveProperty("href", "https://status.example.edu/b");
  });

  it("has no axe violations", async () => {
    const { container } = render(
      <SiteAlertBanner
        now={now}
        alerts={[
          alert({ id: "a", severity: "outage", linkUrl: "https://status.example.edu/" }),
          alert({ id: "b", severity: "warning" }),
          alert({ id: "c", severity: "info" }),
        ]}
      />,
    );
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("SiteAlerts", () => {
  beforeEach(() => {
    vi.mocked(getUpcomingSiteAlerts).mockReset();
    vi.mocked(log).mockReset();
  });

  it("shows the alerts active at request time", async () => {
    vi.mocked(getUpcomingSiteAlerts).mockResolvedValue([
      alert({ id: "now", startsAt: new Date(Date.now() - 60_000), endsAt: new Date(Date.now() + 60_000), message: "Showing" }),
      alert({ id: "soon", startsAt: new Date(Date.now() + 60_000), endsAt: new Date(Date.now() + 120_000), message: "Scheduled" }),
    ]);
    render(await SiteAlerts());
    expect(banner().textContent).toBe("Notice: Showing");
  });

  it("renders nothing and logs when the alerts can't be read", async () => {
    vi.mocked(getUpcomingSiteAlerts).mockRejectedValue(new Error("connection refused"));
    expect(await SiteAlerts()).toBeNull();
    expect(log).toHaveBeenCalledWith("error", "Service alerts could not be loaded.", expect.anything());
  });
});

describe("admin navigation", () => {
  const navigation = () => screen.getByRole("navigation", { name: "Administration" });

  it("shows Service alerts to administrators only", () => {
    const { unmount } = render(
      <AdminHeader title="Articles" session={{ id: "a", displayName: "Admin", email: null, role: "admin" }} />,
    );
    expect(within(navigation()).getByRole("link", { name: "Service alerts" }).getAttribute("href")).toBe("/admin/alerts");
    unmount();

    render(<AdminHeader title="Articles" session={{ id: "e", displayName: "Student editor", email: null, role: "editor" }} />);
    expect(within(navigation()).queryByRole("link", { name: "Service alerts" })).toBeNull();
    expect(within(navigation()).getByRole("link", { name: "Articles" })).toBeTruthy();
  });
});
