import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdminHeader } from "@/app/admin/shell";
import { adminStyles } from "@/app/admin/admin-styles";
import { axeViolations } from "./axe";

vi.mock("next/server", () => ({ connection: vi.fn(async () => undefined) }));
vi.mock("@/lib/admin/auth", () => ({ getAdminSession: vi.fn(), isAdminAuthConfigured: vi.fn() }));
vi.mock("@/app/admin/version", () => ({ AdminVersion: () => null }));

const admin = { id: "a", displayName: "Jordan Rivera", email: null, role: "admin" } as const;
const editor = { ...admin, role: "editor" } as const;
const studentWorker = { ...admin, role: "student_worker" } as const;

afterEach(() => {
  vi.restoreAllMocks();
});

// The row of links, which scrolls sideways on phones.
function bar() {
  return screen.getByRole("navigation", { name: "Administration" });
}

describe("admin menu bar", () => {
  it("marks the current page and keeps the name and Sign out after the links", async () => {
    const { container } = render(<AdminHeader title="Trash" session={admin} section="trash" />);

    const navigation = screen.getByRole("navigation", { name: "Administration" });
    const current = within(navigation).getByRole("link", { name: "Trash" });
    expect(current.getAttribute("aria-current")).toBe("page");
    // Marked the same way as the Articles page's status tabs: HeroUI's selected tab, a raised pill
    // with no outline and no line under it, and a bold label so it isn't marked by the fill alone.
    const classes = current.className.split(" ");
    expect(classes).toEqual(expect.arrayContaining(adminStyles.tab.split(" ")));
    expect(classes).toEqual(expect.arrayContaining([
      "rounded-md",
      "aria-[current=page]:bg-segment",
      "aria-[current=page]:shadow-surface",
      "aria-[current=page]:text-kb-heading",
    ]));
    for (const link of within(navigation).getAllByRole("link")) {
      // No outline, so the current page can't be mistaken for an outlined row button, and no line
      // under it.
      expect(link.className).not.toMatch(/(^|\s)(\S+:)?border(-|\s|$)|inset|underline/);
      // A hovered link gets the tint, but the current one doesn't, so the two never look alike.
      expect(link.className.split(" ")).toEqual(expect.arrayContaining(["not-aria-[current=page]:hover:bg-kb-hover"]));
      expect(link.className).not.toMatch(/(^|\s)hover:bg-|aria-\[current=page\]:bg-kb-hover/);
      // Only the current page's label is bold, and every label reserves the bold width, so the
      // links don't move when another page is current.
      const [shown, spacer] = link.querySelectorAll<HTMLElement>("span > span");
      expect(shown.classList.contains("font-bold")).toBe(link === current);
      expect(spacer.textContent).toBe(shown.textContent);
      expect(spacer.getAttribute("aria-hidden")).toBe("true");
      expect(spacer.className.split(" ")).toEqual(expect.arrayContaining(["invisible", "font-bold"]));
    }
    expect(within(navigation).getAllByRole("link").filter((link) => link.hasAttribute("aria-current"))).toHaveLength(1);

    const signOut = screen.getByRole("button", { name: "Sign out" });
    expect(navigation.compareDocumentPosition(screen.getByText("Jordan Rivera")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(navigation.compareDocumentPosition(signOut) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows the administrator-only sections, including Import / Export, to administrators only", () => {
    const adminOnly = ["Import / Export", "Users", "Search insights", "Search synonyms", "Service alerts", "Activity", "Trash"];
    const { unmount } = render(<AdminHeader title="Articles" session={admin} />);
    for (const name of adminOnly) expect(within(bar()).getByRole("link", { name })).toBeTruthy();
    unmount();

    render(<AdminHeader title="Articles" session={editor} />);
    for (const name of adminOnly) expect(within(bar()).queryByRole("link", { name }), name).toBeNull();
    // Editors manage topics and the Getting started page.
    expect(within(bar()).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/admin", "/admin/topics", "/admin/getting-started",
    ]);
  });

  it("shows student workers only Articles, since they don't manage topics or Getting started, and names their role", async () => {
    const { container } = render(<AdminHeader title="Articles" session={studentWorker} />);
    expect(within(bar()).getAllByRole("link").map((link) => link.textContent)).toEqual(["ArticlesArticles"]);
    expect(screen.getByText("Student worker")).toBeTruthy();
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

  it.each([["administrators", admin], ["editors", editor]])("keeps the name and Sign out out of the scrolling row for %s", (_, session) => {
    render(<AdminHeader title="Articles" session={session} />);

    const signOut = screen.getByRole("button", { name: "Sign out" });
    expect(bar().contains(signOut)).toBe(false);
    expect(bar().contains(screen.getByText("Jordan Rivera"))).toBe(false);
    // On phones it's a row of its own under the links, with a 44 pixel button.
    const account = signOut.closest("form")!.parentElement!;
    expect(account.parentElement).toBe(bar().parentElement);
    expect(account.className).toContain("max-[42rem]:border-t");
    expect(signOut.className).toContain("max-[42rem]:min-h-11");
    expect(bar().parentElement!.className).toContain("max-[42rem]:grid");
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
    expect(bar().hasAttribute("data-more")).toBe(false);
  });

  it("fades each end of the row while links are hidden past it", () => {
    let scrollWidth = 900;
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(() => scrollWidth);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(360);

    render(<AdminHeader title="Articles" session={admin} />);
    expect(bar().hasAttribute("data-before")).toBe(false);
    expect(bar().hasAttribute("data-more")).toBe(true);
    // One mask, whose two fades are switched on by the two data attributes.
    expect(bar().className).toContain("max-[42rem]:[mask-image:linear-gradient(to_right,transparent,#000_var(--kb-fade-start,0px),#000_calc(100%-var(--kb-fade-end,0px)),transparent)]");
    expect(bar().className).toContain("data-[before]:[--kb-fade-start:3rem]");
    expect(bar().className).toContain("data-[more]:[--kb-fade-end:3rem]");

    bar().scrollLeft = 540;
    fireEvent.scroll(bar());
    expect(bar().hasAttribute("data-more")).toBe(false);
    expect(bar().hasAttribute("data-before")).toBe(true);

    bar().scrollLeft = 100;
    fireEvent.scroll(bar());
    expect(bar().hasAttribute("data-more")).toBe(true);
    expect(bar().hasAttribute("data-before")).toBe(true);

    // Everything fits.
    scrollWidth = 360;
    bar().scrollLeft = 0;
    fireEvent.scroll(bar());
    expect(bar().hasAttribute("data-more")).toBe(false);
    expect(bar().hasAttribute("data-before")).toBe(false);
  });

  // The row is 0-360 wide and 900 wide inside; each link is 120 wide, laid out from the row's scroll
  // position.
  function layOutRow() {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(900);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(360);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const row = this.closest("nav")!;
      const links = Array.from(row.querySelectorAll("a"));
      const index = links.indexOf(this as HTMLAnchorElement);
      const box = index < 0 ? { left: 0, width: 360 } : { left: index * 120 - row.scrollLeft, width: 120 };
      return { ...box, right: box.left + box.width, top: 0, bottom: 44, height: 44, x: box.left, y: 0, toJSON: () => box };
    });
  }

  it("scrolls a link that gets keyboard focus clear of the fades, using the row's scroll padding", () => {
    layOutRow();
    render(<AdminHeader title="Articles" session={admin} />);
    expect(bar().className).toContain("max-[42rem]:scroll-px-12");
    bar().style.scrollPaddingInline = "48px";

    // The third link, 240-360, ends under the right-hand fade: scroll it 48px to the left.
    act(() => within(bar()).getAllByRole("link")[2].focus());
    expect(bar().scrollLeft).toBe(48);

    // The first link, now at -48, is under the left-hand fade: scroll back 96px so it starts 48px
    // in (jsdom doesn't stop at 0 the way a browser does).
    act(() => within(bar()).getAllByRole("link")[0].focus());
    expect(bar().scrollLeft).toBe(-48);
  });

  it("leaves the row still when a click or tap focuses a link under a fade, so the click lands on it", () => {
    layOutRow();
    // jsdom counts every focus as visible; a browser doesn't match :focus-visible after a click or tap.
    const matches = Element.prototype.matches;
    vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, selector: string) {
      return selector === ":focus-visible" ? false : matches.call(this, selector);
    });
    render(<AdminHeader title="Articles" session={admin} />);
    bar().style.scrollPaddingInline = "48px";

    const third = within(bar()).getAllByRole("link")[2];
    fireEvent.pointerDown(third);
    act(() => third.focus());
    expect(document.activeElement).toBe(third);
    expect(bar().scrollLeft).toBe(0);
  });
});
