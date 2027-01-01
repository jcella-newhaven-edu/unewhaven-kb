import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminMenu, forgetAdminMenuChoice } from "@/app/admin/admin-menu";
import { deniedHref, deniedNotice, navGroups, navItems, showsSection, visibleNavGroups } from "@/app/admin/admin-nav";
import { AdminBackLink, AdminFrame, AdminGate, AdminHeader, AdminPage, adminDetailsMetadata } from "@/app/admin/shell";
import { metadata as notFoundMetadata } from "@/app/not-found";
import { VersionControl } from "@/app/admin/version-dialog";
import { getAdminSession, isAdminAuthConfigured } from "@/lib/admin/auth";
import { axeViolations } from "./axe";
import { stubMatchMedia } from "./match-media";
import { expectTooltipThroughScroll, fakeTooltipClock, wait } from "./tooltip-through-scroll";

// The browser's cookies, as the server reads them.
const requestCookies = vi.hoisted(() => new Map<string, string>());
vi.mock("next/server", () => ({ connection: vi.fn(async () => undefined) }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => requestCookies.has(name) ? { name, value: requestCookies.get(name)! } : undefined }),
}));
vi.mock("@/lib/admin/auth", () => ({ getAdminSession: vi.fn(), isAdminAuthConfigured: vi.fn() }));
vi.mock("@/app/admin/version", () => ({ AdminVersion: () => <p>Version 0.8.0</p> }));

const admin = { id: "a", displayName: "Jordan Rivera", email: null, role: "admin" } as const;
const editor = { ...admin, role: "editor" } as const;
const studentWorker = { ...admin, role: "student_worker" } as const;

beforeEach(() => {
  // The menu's cookie is limited to /admin, so the page needs to be there for the browser to show it.
  window.history.replaceState(null, "", "/admin");
});

afterEach(() => {
  vi.restoreAllMocks();
  requestCookies.clear();
  forgetAdminMenuChoice();
  document.cookie = "kb-admin-menu=; Path=/admin; Max-Age=0";
});

const menu = () => screen.getByRole("navigation", { name: "Administration" });
const menuButton = () => screen.getByRole("button", { name: /^Menu/ });
// Each group is a list named by its label.
const groupNames = () => within(menu()).getAllByRole("list").map((list) => list.getAttribute("aria-labelledby") && document.getElementById(list.getAttribute("aria-labelledby")!)!.textContent);
const linkNames = (list: HTMLElement) => within(list).getAllByRole("link").map((link) => link.textContent);
const classes = (element: Element) => element.className.split(/\s+/);

function renderFrame(session: Parameters<typeof AdminFrame>[0]["session"] = admin, section: Parameters<typeof AdminFrame>[0]["section"] = "articles", menuCollapsed = false) {
  return render(
    <AdminFrame session={session} section={section} menuCollapsed={menuCollapsed}>
      <AdminHeader title="Page title" />
      <p>Page content</p>
    </AdminFrame>,
  );
}

describe("admin menu groups", () => {
  it("groups an administrator's pages under Content, Search, Site and Administration, in that order", async () => {
    const { container } = renderFrame();

    expect(groupNames()).toEqual(["Content", "Search", "Site", "Administration"]);
    const [content, search, site, administration] = within(menu()).getAllByRole("list");
    expect(linkNames(content)).toEqual(["Articles", "Topics", "Getting started", "Trash"]);
    expect(linkNames(search)).toEqual(["Search insights", "Search synonyms"]);
    expect(linkNames(site)).toEqual(["Service alerts"]);
    expect(linkNames(administration)).toEqual(["Users", "Activity", "Import / Export"]);
    expect(within(menu()).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/admin", "/admin/topics", "/admin/getting-started", "/admin/trash", "/admin/search-insights", "/admin/search-synonyms",
      "/admin/alerts", "/admin/users", "/admin/activity", "/admin/content-transfer",
    ]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("gives editors the same menu with only their pages, and drops the groups left empty", async () => {
    const { container } = renderFrame(editor);

    expect(groupNames()).toEqual(["Content"]);
    expect(linkNames(menu())).toEqual(["Articles", "Topics", "Getting started"]);
    for (const name of ["Search", "Site", "Administration"]) expect(within(menu()).queryByText(name)).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows student workers only Articles, since they don't manage topics or Getting started, and names their role", async () => {
    const { container } = renderFrame(studentWorker);

    expect(groupNames()).toEqual(["Content"]);
    expect(linkNames(menu())).toEqual(["Articles"]);
    expect(screen.getByText("Student worker")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("keeps each role's sections as before", () => {
    const adminOnly = ["content-transfer", "users", "search-insights", "search-synonyms", "alerts", "activity", "trash"] as const;
    for (const id of adminOnly) {
      expect(showsSection(id, "admin"), id).toBe(true);
      expect(showsSection(id, "editor"), id).toBe(false);
      expect(showsSection(id, "student_worker"), id).toBe(false);
    }
    for (const id of ["topics", "getting-started"] as const) {
      expect(showsSection(id, "editor"), id).toBe(true);
      expect(showsSection(id, "student_worker"), id).toBe(false);
    }
    expect(showsSection("articles", "student_worker")).toBe(true);
    expect(visibleNavGroups("student_worker")).toEqual([{ label: "Content", items: [navItems.articles] }]);
  });

  it("lists every menu page in exactly one group", () => {
    const grouped = navGroups.flatMap(({ ids }) => ids);
    expect([...grouped].sort()).toEqual(Object.keys(navItems).sort());
    expect(new Set(grouped).size).toBe(grouped.length);
  });
});

describe("the current page", () => {
  it("is marked with aria-current and only a shaded background and a bold label", () => {
    renderFrame(admin, "trash");

    const links = within(menu()).getAllByRole("link");
    const current = within(menu()).getByRole("link", { name: "Trash" });
    expect(links.filter((link) => link.hasAttribute("aria-current"))).toEqual([current]);
    expect(current.getAttribute("aria-current")).toBe("page");
    expect(classes(current)).toEqual(expect.arrayContaining([
      "aria-[current=page]:bg-kb-highlight",
      "aria-[current=page]:font-bold",
      "aria-[current=page]:text-kb-heading",
      // A step darker inside the phone menu's shaded panel.
      "max-lg:aria-[current=page]:bg-kb-line",
    ]));
    for (const link of links) {
      // Never an edge bar, a border, an inset shadow or a line under it.
      expect(link.className).not.toMatch(/(^|\s)(\S+:)?(border|shadow|ring|underline|decoration|before:|after:)/);
      expect(link.className.replace("kb-focus-inset", "")).not.toMatch(/inset/);
      // A hovered link gets the tint, but the current one doesn't, so the two never look alike.
      expect(classes(link)).toEqual(expect.arrayContaining(["not-aria-[current=page]:hover:bg-kb-hover"]));
      expect(link.className).not.toMatch(/(^|\s)hover:bg-/);
      // The focus outline is drawn inside the link, so the menu's scrolling column can't clip it.
      expect(classes(link)).toContain("kb-focus-inset");
    }
  });

  it("has no menu item on the version history page, which the menu's version line links to", () => {
    renderFrame(admin, "versions");

    expect(within(menu()).getAllByRole("link").some((link) => link.hasAttribute("aria-current"))).toBe(false);
    expect(menuButton().textContent).toContain("Version history");
  });
});

describe("the menu's layout", () => {
  it("is a 14rem column beside the page from 64rem, staying in view while the page scrolls", () => {
    const { container } = renderFrame();

    const frame = container.querySelector("[data-admin-frame]")!;
    expect(classes(frame)).toEqual(expect.arrayContaining(["lg:grid", "lg:grid-cols-[14rem_minmax(0,1fr)]"]));
    const [column, page] = Array.from(frame.children);
    expect(column.contains(menu())).toBe(true);
    expect(page.textContent).toContain("Page content");
    expect(classes(page)).toContain("min-w-0");
    // kb-rail (globals.css): sticky under the header, scrolling on its own, 1.75rem down like the page.
    const sticky = menu().closest("[class*='lg:kb-rail']")!;
    expect(sticky).toBeTruthy();
    expect(classes(sticky)).toEqual(expect.arrayContaining(["lg:kb-rail", "[--kb-rail-gap:1.75rem]"]));
  });

  it("widens the site's frame to 88rem on admin pages from 64rem, header and footer included", () => {
    const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");
    expect(css).toMatch(/@media \(width >= 64rem\) \{\s*body:has\(main\[data-admin-page\]\) \.kb-shell \{\s*width: min\(88rem, calc\(100% - 2 \* var\(--kb-gutter\)\)\);/);
  });

  it("marks the admin page's frame outside its Suspense boundary, so the width doesn't wait for the page", () => {
    render(<AdminPage><p>Page</p></AdminPage>);
    const main = screen.getByRole("main");
    expect(main.hasAttribute("data-admin-page")).toBe(true);
    expect(main.classList).toContain("kb-shell");
  });

  it("keeps the name, role and Sign out at the end of the menu, outside the list of links", () => {
    renderFrame();

    const signOut = screen.getByRole("button", { name: "Sign out" });
    expect(menu().contains(signOut)).toBe(false);
    expect(menu().compareDocumentPosition(signOut) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(menu().compareDocumentPosition(screen.getByText("Jordan Rivera")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText("Administrator")).toBeTruthy();
    expect(signOut.closest("form")!.getAttribute("action")).toBe("/api/admin/auth/logout");
    expect(signOut.closest("form")!.getAttribute("method")).toBe("post");
    // 44 pixels where the menu is the phone and tablet panel, and on touch screens.
    expect(classes(signOut)).toEqual(expect.arrayContaining(["max-lg:min-h-11", "pointer-coarse:min-h-11"]));
  });

  it("gives every link a 44 pixel row below 64rem and on touch screens", () => {
    renderFrame();
    for (const link of within(menu()).getAllByRole("link")) expect(classes(link)).toEqual(expect.arrayContaining(["max-lg:min-h-11", "pointer-coarse:min-h-11"]));
    expect(classes(menuButton())).toEqual(expect.arrayContaining(["min-h-12", "lg:hidden"]));
  });
});

describe("the phone and tablet Menu button", () => {
  const panel = () => document.getElementById(menuButton().getAttribute("aria-controls")!)!;

  it("names the current page and starts closed", async () => {
    const { container } = renderFrame(admin, "search-insights");

    expect(menuButton().getAttribute("aria-expanded")).toBe("false");
    expect(menuButton().textContent).toBe("Menu, current page: Search insights");
    expect(panel().contains(menu())).toBe(true);
    // Hidden only below 64rem, where the button shows; always shown beside the page from 64rem.
    expect(classes(panel())).toContain("max-lg:hidden");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("opens and closes the menu", async () => {
    const { container } = renderFrame();

    fireEvent.click(menuButton());
    expect(menuButton().getAttribute("aria-expanded")).toBe("true");
    expect(classes(panel())).not.toContain("max-lg:hidden");
    expect(await axeViolations(container)).toEqual([]);

    fireEvent.click(menuButton());
    expect(menuButton().getAttribute("aria-expanded")).toBe("false");
    expect(classes(panel())).toContain("max-lg:hidden");
  });

  it("closes on Escape and puts focus back on the button", () => {
    renderFrame();

    fireEvent.click(menuButton());
    const link = within(menu()).getByRole("link", { name: "Topics" });
    act(() => link.focus());
    fireEvent.keyDown(link, { key: "Escape" });
    expect(menuButton().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(menuButton());
  });

  it("leaves Escape alone while it's closed", () => {
    renderFrame();

    const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    act(() => {
      menuButton().dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(false);
  });

  it("closes when a link in it is followed", () => {
    renderFrame();

    fireEvent.click(menuButton());
    const link = within(menu()).getByRole("link", { name: "Users" });
    // Stop jsdom from trying to navigate.
    link.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(link);
    expect(menuButton().getAttribute("aria-expanded")).toBe("false");
  });
  it("stays open behind the version line's What's new dialog when a link or key in the dialog reaches it, or Escape closes the dialog", async () => {
    const user = userEvent.setup();
    render(
      <AdminMenu
        role="admin"
        section="articles"
        displayName="Jordan Rivera"
        initialCollapsed={false}
        version={<VersionControl details={{ version: "0.2.0", number: 64, time: "2026-12-23T15:42:00.000Z", commit: "0123456789abcdef0123456789abcdef01234567" }} release={null} unreleased={null} />}
      >
        <p>Page content</p>
      </AdminMenu>,
    );

    await user.click(menuButton());
    // Found before the dialog opens: a modal hides the rest of the page from role queries.
    const button = menuButton();
    const menuPanel = panel();
    const version = within(menuPanel).getByRole("button", { name: "v0.2.0 (build 64)" });
    await user.click(version);
    const dialog = await screen.findByRole("dialog", { name: "What's new in 0.2.0" });
    // The dialog is drawn outside the panel, but it's the panel's child in React, which passes its clicks on.
    expect(menuPanel.contains(dialog)).toBe(false);
    const commit = within(dialog).getByRole("link", { name: /^0123456/ });
    // Stop jsdom from trying to navigate, as a link opened in a new tab leaves the page.
    commit.addEventListener("click", (event) => event.preventDefault());
    await user.click(commit);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    // The dialog leaves an Escape with a modifier alone, so it reaches the menu's key handler.
    await user.keyboard("{Shift>}{Escape}{/Shift}");
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(button.getAttribute("aria-expanded")).toBe("true");

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(button.getAttribute("aria-expanded")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(version));
  });
});

describe("collapsing the menu", () => {
  const toggle = () => document.querySelector<HTMLButtonElement>("[data-menu-toggle]")!;
  const frame = () => document.querySelector("[data-admin-frame]")!;
  const separators = () => document.querySelectorAll("[data-menu-separator]");
  const menuCookie = () => document.cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith("kb-admin-menu="));
  // A window 64rem or wider, where the menu is the column beside the page, or a narrower one.
  const windowWidth = (wide: boolean) => stubMatchMedia(wide ? "(width >= 64rem)" : null);
  const wideWindow = () => windowWidth(true);
  // jsdom has no styles, so the phone Menu button (hidden from 64rem) is still the first stop.
  const tabTo = async (user: ReturnType<typeof userEvent.setup>, element: Element) => {
    for (let step = 0; step < 5 && document.activeElement !== element; step++) await user.tab();
    expect(document.activeElement).toBe(element);
  };
  const noTooltip = async () => {
    // Longer than the hover delay, so a tooltip that was going to open has.
    await wait(400);
    expect(screen.queryByRole("tooltip")).toBeNull();
  };

  it("starts expanded, with a Collapse menu button at the top of the column that controls the menu's list", async () => {
    const { container } = renderFrame();

    expect(toggle()).toBe(screen.getByRole("button", { name: "Collapse menu" }));
    expect(toggle().textContent).toBe("Collapse menu");
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(toggle().getAttribute("aria-controls")).toBe(menu().id);
    expect(menu().id).not.toBe("");
    // First in the column, before the links, and only from 64rem (the Menu button's panel has none).
    expect(toggle().compareDocumentPosition(menu()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(classes(toggle())).toContain("max-lg:hidden");
    expect(frame().getAttribute("data-menu")).toBe("expanded");
    expect(separators()).toHaveLength(0);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("collapses to the icon rail and back, keeping focus on the button and the choice in a cookie", async () => {
    const user = userEvent.setup();
    renderFrame();

    await user.click(toggle());
    expect(toggle()).toBe(screen.getByRole("button", { name: "Expand menu" }));
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(toggle());
    expect(frame().getAttribute("data-menu")).toBe("collapsed");
    expect(classes(frame())).toEqual(expect.arrayContaining(["lg:grid-cols-[4.5rem_minmax(0,1fr)]"]));
    expect(classes(frame())).not.toContain("lg:grid-cols-[14rem_minmax(0,1fr)]");
    expect(menuCookie()).toBe("kb-admin-menu=collapsed");

    // The keyboard works the same, and expanding removes the cookie: expanded is the default.
    await user.keyboard("{Enter}");
    expect(toggle()).toBe(screen.getByRole("button", { name: "Collapse menu" }));
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(toggle());
    expect(frame().getAttribute("data-menu")).toBe("expanded");
    expect(menuCookie()).toBeUndefined();
  });

  it("keeps the browser's latest choice over a page rendered before it, as when Back shows a page from the router's cache", async () => {
    const user = userEvent.setup();
    // Collapsed on one page...
    const first = renderFrame();
    await user.click(toggle());
    expect(menuCookie()).toBe("kb-admin-menu=collapsed");
    first.unmount();

    // ...then expanded on the next, which removes the cookie...
    const second = renderFrame(admin, "topics", true);
    expect(frame().getAttribute("data-menu")).toBe("collapsed");
    await user.click(toggle());
    expect(menuCookie()).toBeUndefined();
    second.unmount();

    // ...and Back brings the first page back from the cache, still rendered collapsed: it opens expanded.
    renderFrame(admin, "articles", true);
    expect(frame().getAttribute("data-menu")).toBe("expanded");
    expect(toggle()).toBe(screen.getByRole("button", { name: "Collapse menu" }));
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
  });

  it("keeps the choice on later pages when the browser refuses the cookie", async () => {
    // A browser that drops every cookie the page writes.
    Object.defineProperty(document, "cookie", { configurable: true, get: () => "", set: () => {} });
    try {
      const user = userEvent.setup();
      const first = renderFrame();
      await user.click(toggle());
      expect(frame().getAttribute("data-menu")).toBe("collapsed");
      expect(document.cookie).toBe("");
      first.unmount();

      // The server never saw a cookie, so it rendered the next page expanded; the browser's choice wins.
      renderFrame(admin, "topics", false);
      expect(frame().getAttribute("data-menu")).toBe("collapsed");
      expect(toggle()).toBe(screen.getByRole("button", { name: "Expand menu" }));
      expect(toggle().getAttribute("aria-expanded")).toBe("false");
    } finally {
      // Back to jsdom's own cookie jar, on Document.prototype.
      delete (document as { cookie?: string }).cookie;
    }
  });

  it("starts collapsed when the server read the cookie, with the button saying Expand menu", async () => {
    document.cookie = "kb-admin-menu=collapsed; Path=/admin";
    const { container } = renderFrame(admin, "articles", true);

    expect(toggle().textContent).toBe("Expand menu");
    expect(screen.getByRole("button", { name: "Expand menu" }).getAttribute("aria-expanded")).toBe("false");
    expect(frame().getAttribute("data-menu")).toBe("collapsed");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("keeps each link's label as its name in the rail, and turns group headings into thin lines that still name the lists", async () => {
    const { container } = renderFrame(admin, "articles", true);

    expect(linkNames(menu())).toEqual(["Articles", "Topics", "Getting started", "Trash", "Search insights", "Search synonyms", "Service alerts", "Users", "Activity", "Import / Export"]);
    for (const link of within(menu()).getAllByRole("link")) {
      const label = link.querySelector("span")!;
      // Read by screen readers only, from 64rem; the phone panel still shows it.
      expect(classes(label)).toContain("lg:sr-only");
      expect(classes(label)).not.toContain("sr-only");
      expect(link.querySelector("svg")!.getAttribute("aria-hidden")).toBe("true");
    }
    expect(groupNames()).toEqual(["Content", "Search", "Site", "Administration"]);
    for (const list of within(menu()).getAllByRole("list")) {
      expect(classes(document.getElementById(list.getAttribute("aria-labelledby")!)!)).toContain("lg:sr-only");
    }
    expect(separators()).toHaveLength(4);
    for (const line of separators()) {
      expect(line.getAttribute("aria-hidden")).toBe("true");
      expect(classes(line)).toEqual(expect.arrayContaining(["hidden", "lg:block", "h-px", "bg-kb-line"]));
    }
    expect(await axeViolations(container)).toEqual([]);
  });

  it("marks the current page in the rail with aria-current and only the shaded background", () => {
    renderFrame(admin, "trash", true);

    const links = within(menu()).getAllByRole("link");
    const current = within(menu()).getByRole("link", { name: "Trash" });
    expect(links.filter((link) => link.hasAttribute("aria-current"))).toEqual([current]);
    expect(current.getAttribute("aria-current")).toBe("page");
    expect(classes(current)).toEqual(expect.arrayContaining(["aria-[current=page]:bg-kb-highlight", "aria-[current=page]:font-bold"]));
    for (const link of links) {
      expect(link.className).not.toMatch(/(^|\s)(\S+:)?(border|shadow|ring|underline|decoration|before:|after:)/);
      expect(link.className.replace("kb-focus-inset", "")).not.toMatch(/inset/);
    }
  });

  it("names each rail item in a tooltip on keyboard focus and hover, and Escape hides it", async () => {
    wideWindow();
    const user = userEvent.setup();
    renderFrame(admin, "articles", true);

    await tabTo(user, toggle());
    await waitFor(() => expect(screen.getByRole("tooltip").textContent).toBe("Expand menu"));
    await user.tab();
    expect(document.activeElement).toBe(within(menu()).getByRole("link", { name: "Articles" }));
    await waitFor(() => expect(screen.getByRole("tooltip").textContent).toBe("Articles"));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
  });

  it.each([
    ["Expand menu", "page", () => toggle()],
    ["Articles", "rail", () => within(menu()).getByRole("link", { name: "Articles" })],
    ["Import / Export", "page", () => within(menu()).getByRole("link", { name: "Import / Export" })],
    ["Jordan Rivera, Administrator", "page", () => screen.getByRole("img", { name: "Signed in as Jordan Rivera, Administrator" })],
    ["Sign out", "rail", () => screen.getByRole("button", { name: "Sign out" })],
  ] as const)("keeps the rail's %s tooltip showing after a scroll of the %s while it has keyboard focus", async (name, scrolled, control) => {
    wideWindow();
    fakeTooltipClock();
    renderFrame(admin, "articles", true);
    // The sticky rail's own box, which scrolls when the window is too short for it.
    const rail = document.querySelector("[data-admin-menu] > div")!;
    expect(classes(rail)).toContain("lg:kb-rail");

    await expectTooltipThroughScroll(control(), name, scrolled === "rail" ? rail : window);
  });

  it("names a rail item in a tooltip on hover", async () => {
    wideWindow();
    fakeTooltipClock();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderFrame(admin, "articles", true);

    await user.click(document.body);
    await user.hover(within(menu()).getByRole("link", { name: "Search synonyms" }));
    await waitFor(() => expect(screen.getByRole("tooltip").textContent).toBe("Search synonyms"));
  });

  it("shows no tooltips while the menu is expanded, since the labels show", async () => {
    wideWindow();
    fakeTooltipClock();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderFrame();

    await tabTo(user, toggle());
    await user.tab();
    await user.hover(within(menu()).getByRole("link", { name: "Topics" }));
    await noTooltip();
  });

  it("shows no tooltips below 64rem, where the Menu button's panel shows the labels", async () => {
    windowWidth(false);
    fakeTooltipClock();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderFrame(admin, "articles", true);

    await user.click(menuButton());
    await user.hover(within(menu()).getByRole("link", { name: "Topics" }));
    await noTooltip();
  });

  it("makes the account compact: initials named in a tooltip, and Sign out as an icon button named Sign out", async () => {
    wideWindow();
    const user = userEvent.setup();
    const { container } = renderFrame(admin, "articles", true);

    const badge = screen.getByRole("img", { name: "Signed in as Jordan Rivera, Administrator" });
    expect(badge.textContent).toBe("JR");
    expect(badge.tabIndex).toBe(0);
    expect(classes(badge)).toEqual(expect.arrayContaining(["hidden", "lg:inline-flex", "pointer-coarse:size-11"]));
    // The name and role in words are hidden from 64rem, where the badge names them instead.
    expect(classes(screen.getByText("Jordan Rivera").parentElement!)).toContain("lg:hidden");

    const signOut = screen.getByRole("button", { name: "Sign out" });
    expect(classes(signOut.querySelector("span")!)).toContain("lg:sr-only");
    expect(signOut.querySelector("svg")!.getAttribute("aria-hidden")).toBe("true");
    expect(classes(signOut)).toEqual(expect.arrayContaining(["pointer-coarse:min-h-11", "pointer-coarse:min-w-11"]));
    expect(signOut.closest("form")!.getAttribute("action")).toBe("/api/admin/auth/logout");

    for (let step = 0; step < 20 && document.activeElement !== badge; step++) await user.tab();
    expect(document.activeElement).toBe(badge);
    await waitFor(() => expect(screen.getByRole("tooltip").textContent).toBe("Jordan Rivera, Administrator"));
    await user.tab();
    expect(document.activeElement).toBe(signOut);
    await waitFor(() => expect(screen.getByRole("tooltip").textContent).toBe("Sign out"));
    expect(await axeViolations(container)).toEqual([]);
  });

  it("gives editors and student workers the same rail with only their pages", async () => {
    const editorView = renderFrame(editor, "topics", true);
    expect(linkNames(menu())).toEqual(["Articles", "Topics", "Getting started"]);
    expect(within(menu()).getByRole("link", { name: "Topics" }).getAttribute("aria-current")).toBe("page");
    expect(separators()).toHaveLength(1);
    expect(screen.getByRole("img", { name: "Signed in as Jordan Rivera, Editor" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Expand menu" })).toBeTruthy();
    expect(await axeViolations(editorView.container)).toEqual([]);
    editorView.unmount();

    const studentView = renderFrame(studentWorker, "articles", true);
    expect(linkNames(menu())).toEqual(["Articles"]);
    expect(groupNames()).toEqual(["Content"]);
    expect(separators()).toHaveLength(1);
    expect(screen.getByRole("img", { name: "Signed in as Jordan Rivera, Student worker" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
    expect(await axeViolations(studentView.container)).toEqual([]);
  });

  it("keeps rail items at least 44 pixels on touch screens", () => {
    renderFrame(admin, "articles", true);

    for (const item of [toggle(), ...within(menu()).getAllByRole("link")]) {
      expect(classes(item)).toEqual(expect.arrayContaining(["pointer-coarse:min-h-11", "lg:w-12"]));
    }
  });

  it("changes nothing below 64rem: every rail style applies from 64rem only", () => {
    renderFrame(admin, "articles", true);

    for (const item of [toggle(), ...within(menu()).getAllByRole("link")]) {
      for (const name of ["mx-auto", "w-12", "justify-center", "gap-0", "px-0"]) {
        expect(classes(item)).toContain(`lg:${name}`);
        expect(classes(item)).not.toContain(name);
      }
    }
    // The phone and tablet Menu button still opens the full list with its labels.
    fireEvent.click(menuButton());
    expect(menuButton().getAttribute("aria-expanded")).toBe("true");
    expect(menuButton().textContent).toBe("Menu, current page: Articles");
  });

  it("eases the column's width only when motion is allowed", () => {
    renderFrame();

    expect(classes(frame())).toEqual(expect.arrayContaining([
      "motion-safe:lg:transition-[grid-template-columns,column-gap]",
      "motion-safe:lg:duration-200",
    ]));
    expect(frame().className).not.toMatch(/(^|\s)(min-\[64rem\]:)?transition/);
  });
});

describe("the server's render of the menu", () => {
  const gate = () => AdminGate({ section: "users", render: () => <AdminHeader title="Users" /> });

  beforeEach(() => {
    vi.mocked(isAdminAuthConfigured).mockReturnValue(true);
    vi.mocked(getAdminSession).mockResolvedValue(admin);
  });

  it("is collapsed when the browser's cookie says so, and hydrates without changing", async () => {
    requestCookies.set("kb-admin-menu", "collapsed");
    document.cookie = "kb-admin-menu=collapsed; Path=/admin";
    const page = await gate();
    const html = renderToString(page);
    expect(html).toContain('data-menu="collapsed"');
    expect(html).toContain("Expand menu");

    const container = document.createElement("div");
    container.innerHTML = html;
    document.body.append(container);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const root = await act(async () => hydrateRoot(container, page));
    expect(errors).not.toHaveBeenCalled();
    expect(container.querySelector("[data-admin-frame]")!.getAttribute("data-menu")).toBe("collapsed");
    expect(within(container).getByRole("button", { name: "Expand menu" })).toBeTruthy();
    act(() => root.unmount());
    container.remove();
  });

  it("is expanded with no cookie or a value it doesn't know", async () => {
    expect(renderToString(await gate())).toContain('data-menu="expanded"');
    requestCookies.set("kb-admin-menu", "wide");
    const html = renderToString(await gate());
    expect(html).toContain('data-menu="expanded"');
    expect(html).toContain("Collapse menu");
  });
});

describe("AdminHeader", () => {
  it("shows the page's title, a back link above it and actions beside it", () => {
    render(<AdminHeader title="Edit article" actions={<button type="button">Act</button>}><a href="/admin">Back</a></AdminHeader>);

    const heading = screen.getByRole("heading", { level: 1, name: "Edit article" });
    expect(heading.previousElementSibling!.textContent).toBe("Back");
    expect(screen.getByRole("button", { name: "Act" })).toBeTruthy();
    expect(screen.queryByRole("navigation")).toBeNull();
  });
});

describe("AdminBackLink", () => {
  it("links back to a section's list in the same style on every details page, the user details page included", () => {
    render(<><AdminBackLink section="users" /><AdminBackLink section="alerts" /></>);
    const users = screen.getByRole("link", { name: "Back to users" });
    const alerts = screen.getByRole("link", { name: "Back to service alerts" });
    expect(users.getAttribute("href")).toBe("/admin/users");
    expect(users.className).toBe(alerts.className);
    // Underlined only on hover, like a back link, not always, like a text action.
    expect(users.className).toContain("hover:underline");
  });
});

describe("AdminGate", () => {
  it("puts a signed-in page beside the menu, with the page's section current and the version line at the menu's end", async () => {
    vi.mocked(isAdminAuthConfigured).mockReturnValue(true);
    vi.mocked(getAdminSession).mockResolvedValue(admin);

    const { container } = render(await AdminGate({ section: "activity", render: () => <AdminHeader title="Activity" /> }));

    expect(within(menu()).getByRole("link", { name: "Activity" }).getAttribute("aria-current")).toBe("page");
    const page = screen.getByRole("heading", { level: 1, name: "Activity" }).closest("[data-admin-frame] > div:last-child")!;
    expect(page.textContent).not.toContain("Version 0.8.0");
    // Last in the menu's panel, after the signed-in name and Sign out, so the phone menu has it too.
    const panel = container.querySelector("[data-admin-menu] [id]:has(> nav)")!;
    expect(panel.lastElementChild!.textContent).toBe("Version 0.8.0");
    expect(panel.lastElementChild!.previousElementSibling!.hasAttribute("data-menu-account")).toBe(true);
  });

  it.each([
    ["editor", editor, ["users", "activity", "trash", "search-insights", "search-synonyms", "alerts", "content-transfer"]],
    ["student worker", studentWorker, ["users", "topics", "getting-started", "trash", "alerts"]],
  ] as const)("sends %s to Articles with the page named, before the page loads anything", async (_name, session, sections) => {
    vi.mocked(isAdminAuthConfigured).mockReturnValue(true);
    vi.mocked(getAdminSession).mockResolvedValue(session);
    for (const section of sections) {
      const render = vi.fn(() => <p>Secret</p>);
      await expect(AdminGate({ section, render }), section).rejects.toMatchObject({
        digest: expect.stringContaining(`;/admin?denied=${section};`),
      });
      expect(render).not.toHaveBeenCalled();
    }
  });

  it("lets every role open the pages its menu offers", async () => {
    vi.mocked(isAdminAuthConfigured).mockReturnValue(true);
    for (const session of [admin, editor, studentWorker]) {
      vi.mocked(getAdminSession).mockResolvedValue(session);
      const sections = [...visibleNavGroups(session.role).flatMap(({ items }) => items.map(({ id }) => id)), "versions" as const];
      for (const section of sections) {
        render(await AdminGate({ section, render: () => <p>Page {section}</p> }));
        expect(screen.getByText(`Page ${section}`), `${session.role} ${section}`).toBeTruthy();
        cleanup();
      }
    }
  });

  it("shows the sign-in card without a menu when signed out", async () => {
    vi.mocked(isAdminAuthConfigured).mockReturnValue(true);
    vi.mocked(getAdminSession).mockResolvedValue(null);

    const { container } = render(await AdminGate({ section: "articles", render: () => <p>Secret</p> }));

    expect(screen.getByRole("heading", { level: 1, name: "Knowledge base administration" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sign in with Microsoft" })).toBeTruthy();
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(container.querySelector("[data-admin-frame]")).toBeNull();
    expect(screen.queryByText("Secret")).toBeNull();
  });
});

describe("the notice for a page someone's role can't open", () => {
  it("names the page by its menu label, only for a role that really can't open it", () => {
    expect(deniedHref("users")).toBe("/admin?denied=users");
    expect(deniedNotice("users", "editor")).toBe("You don’t have access to Users.");
    expect(deniedNotice("content-transfer", "student_worker")).toBe("You don’t have access to Import / Export.");
    expect(deniedNotice("topics", "student_worker")).toBe("You don’t have access to Topics.");
    expect(deniedNotice("topics", "editor")).toBeUndefined();
    expect(deniedNotice("users", "admin")).toBeUndefined();
    expect(deniedNotice("versions", "student_worker")).toBeUndefined();
    // A data check that doesn't know its page.
    expect(deniedNotice("page", "admin")).toBe("You don’t have access to that page.");
  });

  it("shows nothing for text it doesn't know, so the address can't put words on the page", () => {
    for (const value of [undefined, "", "Payroll", "__proto__", "toString", "hasOwnProperty", ["users", "trash"]]) {
      expect(deniedNotice(value, "student_worker"), String(value)).toBeUndefined();
    }
  });
});

describe("a details page's tab title", () => {
  const find = vi.fn(async (): Promise<unknown> => ({ id: "1" }));

  beforeEach(() => {
    find.mockClear();
    vi.mocked(getAdminSession).mockResolvedValue(admin);
  });

  it("is the not-found page's own title when the record is missing, as the page then says", async () => {
    expect(notFoundMetadata.title).toBe("Page not found");
    expect(await adminDetailsMetadata("users", "User details", find)).toEqual({ title: "User details" });
    find.mockResolvedValueOnce(null);
    expect(await adminDetailsMetadata("users", "User details", find)).toEqual({ title: notFoundMetadata.title });
    find.mockResolvedValueOnce(false);
    expect(await adminDetailsMetadata("topics", undefined, find)).toEqual({ title: notFoundMetadata.title });
    // Found, a page without its own title keeps the admin area's.
    expect(await adminDetailsMetadata("topics", undefined, find)).toEqual({});
  });

  it("looks nothing up for someone who isn't signed in or whose role can't open the page", async () => {
    vi.mocked(getAdminSession).mockResolvedValue(null);
    expect(await adminDetailsMetadata("alerts", "Edit service alert", find)).toEqual({ title: "Edit service alert" });
    vi.mocked(getAdminSession).mockResolvedValue(editor);
    expect(await adminDetailsMetadata("alerts", "Edit service alert", find)).toEqual({ title: "Edit service alert" });
    expect(find).not.toHaveBeenCalled();
  });

  it("keeps the page's title when the lookup fails, leaving the error to the page", async () => {
    find.mockRejectedValueOnce(new Error("database down"));
    expect(await adminDetailsMetadata("search-synonyms", "Edit synonym group", find)).toEqual({ title: "Edit synonym group" });
  });
});
