import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdminHeader } from "@/app/admin/shell";
import { axeViolations } from "./axe";

vi.mock("next/server", () => ({ connection: vi.fn(async () => undefined) }));
vi.mock("@/lib/admin/auth", () => ({ getAdminSession: vi.fn(), isAdminAuthConfigured: vi.fn() }));
vi.mock("@/app/admin/version", () => ({ AdminVersion: () => null }));

const admin = { id: "a", displayName: "Jordan Rivera", email: null, role: "admin" } as const;

afterEach(() => {
  vi.restoreAllMocks();
});

function bar() {
  return screen.getByRole("navigation", { name: "Administration" }).parentElement!;
}

describe("admin menu bar", () => {
  it("marks the current page and keeps the name and Sign out after the links", async () => {
    const { container } = render(<AdminHeader title="Trash" session={admin} section="trash" />);

    const navigation = screen.getByRole("navigation", { name: "Administration" });
    const current = within(navigation).getByRole("link", { name: "Trash" });
    expect(current.getAttribute("aria-current")).toBe("page");
    // Shown by a line under the link as well as its background, not by colour alone.
    expect(current.className).toContain("aria-[current=page]:shadow-[inset_0_-2px_0_var(--kb-heading)]");
    expect(within(navigation).getAllByRole("link").filter((link) => link.hasAttribute("aria-current"))).toHaveLength(1);

    const signOut = screen.getByRole("button", { name: "Sign out" });
    expect(navigation.compareDocumentPosition(screen.getByText("Jordan Rivera")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(navigation.compareDocumentPosition(signOut) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("is one sideways-scrolling row on phones, with 44 pixel links", () => {
    render(<AdminHeader title="Articles" session={admin} />);

    expect(bar().className).toContain("max-[42rem]:flex-nowrap");
    expect(bar().className).toContain("max-[42rem]:overflow-x-auto");
    for (const link of within(bar()).getAllByRole("link")) {
      expect(link.className).toContain("max-[42rem]:min-h-11");
      expect(link.className).toContain("whitespace-nowrap");
    }
  });

  it("scrolls the row so the current page's link shows", () => {
    // jsdom has no layout: give the row a width and the links positions.
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(900);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(360);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const box = this.getAttribute("aria-current") ? { left: 700, width: 80 } : { left: 0, width: 360 };
      return { ...box, right: box.left + box.width, top: 0, bottom: 44, height: 44, x: box.left, y: 0, toJSON: () => box };
    });

    render(<AdminHeader title="Trash" session={admin} section="trash" />);

    // Centred: 700 - 0 - (360 - 80) / 2.
    expect(bar().scrollLeft).toBe(560);
  });

  it("leaves the row alone when it all fits", () => {
    render(<AdminHeader title="Trash" session={admin} section="trash" />);
    expect(bar().scrollLeft).toBe(0);
  });
});
