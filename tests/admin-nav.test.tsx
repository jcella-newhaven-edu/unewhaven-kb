import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { navGroups, navItems, showsSection, visibleNavGroups } from "@/app/admin/admin-nav";
import { AdminFrame, AdminGate, AdminHeader, AdminPage } from "@/app/admin/shell";
import { getAdminSession, isAdminAuthConfigured } from "@/lib/admin/auth";
import { axeViolations } from "./axe";

vi.mock("next/server", () => ({ connection: vi.fn(async () => undefined) }));
vi.mock("@/lib/admin/auth", () => ({ getAdminSession: vi.fn(), isAdminAuthConfigured: vi.fn() }));
vi.mock("@/app/admin/version", () => ({ AdminVersion: () => <p>Version 0.8.0</p> }));

const admin = { id: "a", displayName: "Jordan Rivera", email: null, role: "admin" } as const;
const editor = { ...admin, role: "editor" } as const;
const studentWorker = { ...admin, role: "student_worker" } as const;

afterEach(() => {
  vi.restoreAllMocks();
});

const menu = () => screen.getByRole("navigation", { name: "Administration" });
const menuButton = () => screen.getByRole("button", { name: /^Menu/ });
// Each group is a list named by its label.
const groupNames = () => within(menu()).getAllByRole("list").map((list) => list.getAttribute("aria-labelledby") && document.getElementById(list.getAttribute("aria-labelledby")!)!.textContent);
const linkNames = (list: HTMLElement) => within(list).getAllByRole("link").map((link) => link.textContent);
const classes = (element: Element) => element.className.split(/\s+/);

function renderFrame(session: Parameters<typeof AdminFrame>[0]["session"] = admin, section: Parameters<typeof AdminFrame>[0]["section"] = "articles") {
  return render(
    <AdminFrame session={session} section={section}>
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
      "max-[64rem]:aria-[current=page]:bg-kb-line",
    ]));
    for (const link of links) {
      // Never an edge bar, a border, an inset shadow or a line under it.
      expect(link.className).not.toMatch(/(^|\s)(\S+:)?(border|shadow|ring|underline|decoration|before:|after:)/);
      expect(link.className).not.toMatch(/inset/);
      // A hovered link gets the tint, but the current one doesn't, so the two never look alike.
      expect(classes(link)).toEqual(expect.arrayContaining(["not-aria-[current=page]:hover:bg-kb-hover"]));
      expect(link.className).not.toMatch(/(^|\s)hover:bg-/);
      // The focus outline is drawn inside the link, so the menu's scrolling column can't clip it.
      expect(classes(link)).toEqual(expect.arrayContaining(["focus-visible:outline-2", "focus-visible:-outline-offset-2", "focus-visible:outline-focus"]));
    }
  });

  it("has no menu item on the version history page, which the version line links to", () => {
    renderFrame(admin, "versions");

    expect(within(menu()).getAllByRole("link").some((link) => link.hasAttribute("aria-current"))).toBe(false);
    expect(menuButton().textContent).toContain("Version history");
  });
});

describe("the menu's layout", () => {
  it("is a 14rem column beside the page from 64rem, staying in view while the page scrolls", () => {
    const { container } = renderFrame();

    const frame = container.querySelector("[data-admin-frame]")!;
    expect(classes(frame)).toEqual(expect.arrayContaining(["min-[64rem]:grid", "min-[64rem]:grid-cols-[14rem_minmax(0,1fr)]"]));
    const [column, page] = Array.from(frame.children);
    expect(column.contains(menu())).toBe(true);
    expect(page.textContent).toContain("Page content");
    expect(classes(page)).toContain("min-w-0");
    const sticky = menu().closest("[class*='min-[64rem]:sticky']")!;
    expect(sticky).toBeTruthy();
    expect(classes(sticky)).toEqual(expect.arrayContaining(["min-[64rem]:overflow-y-auto", "min-[64rem]:max-h-[calc(100dvh-var(--kb-header-height)-3rem)]"]));
  });

  it("widens the site's frame to 88rem on admin pages from 64rem, header and footer included", () => {
    const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");
    expect(css).toMatch(/@media \(min-width: 64rem\) \{\s*body:has\(main\[data-admin-page\]\) \.kb-shell \{\s*width: min\(88rem, calc\(100% - 4rem\)\);/);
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
    expect(classes(signOut)).toEqual(expect.arrayContaining(["max-[64rem]:min-h-11", "pointer-coarse:min-h-11"]));
  });

  it("gives every link a 44 pixel row below 64rem and on touch screens", () => {
    renderFrame();
    for (const link of within(menu()).getAllByRole("link")) expect(classes(link)).toEqual(expect.arrayContaining(["max-[64rem]:min-h-11", "pointer-coarse:min-h-11"]));
    expect(classes(menuButton())).toEqual(expect.arrayContaining(["min-h-12", "min-[64rem]:hidden"]));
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
    expect(classes(panel())).toContain("max-[64rem]:hidden");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("opens and closes the menu", async () => {
    const { container } = renderFrame();

    fireEvent.click(menuButton());
    expect(menuButton().getAttribute("aria-expanded")).toBe("true");
    expect(classes(panel())).not.toContain("max-[64rem]:hidden");
    expect(await axeViolations(container)).toEqual([]);

    fireEvent.click(menuButton());
    expect(menuButton().getAttribute("aria-expanded")).toBe("false");
    expect(classes(panel())).toContain("max-[64rem]:hidden");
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

describe("AdminGate", () => {
  it("puts a signed-in page and its version line beside the menu, with the page's section current", async () => {
    vi.mocked(isAdminAuthConfigured).mockReturnValue(true);
    vi.mocked(getAdminSession).mockResolvedValue(admin);

    render(await AdminGate({ section: "activity", render: () => <AdminHeader title="Activity" /> }));

    expect(within(menu()).getByRole("link", { name: "Activity" }).getAttribute("aria-current")).toBe("page");
    const page = screen.getByRole("heading", { level: 1, name: "Activity" }).closest("[data-admin-frame] > div:last-child")!;
    expect(page.textContent).toContain("Version 0.8.0");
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
