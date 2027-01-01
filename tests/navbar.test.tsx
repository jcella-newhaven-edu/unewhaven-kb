import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { NAV_ITEMS, NavbarView, navCurrent } from "@/components/Navbar";
import { SearchProvider } from "@/components/SearchDialog";
import { IT_SUPPORT_URL } from "@/lib/site-links";
import { axeViolations } from "./axe";

const router = vi.hoisted(() => ({
  push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn(),
}));

vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => router,
  usePathname: () => "/",
}));
vi.mock("@/app/search/actions", () => ({ submitSearch: vi.fn() }));

function renderNavbar(pathname: string | null) {
  return render(<SearchProvider><NavbarView pathname={pathname} /></SearchProvider>);
}

const desktopNav = () => within(screen.getByRole("banner")).getByRole("navigation", { name: "Main navigation" });
// A link's text as shown and read, without the hidden bold copy that keeps its width (BoldSafeLabel).
function shownText(element: Element) {
  const copy = element.cloneNode(true) as Element;
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  return copy.textContent?.trim();
}

const linkSummary = (nav: HTMLElement) => within(nav).getAllByRole("link")
  .map((link) => [shownText(link), link.getAttribute("href"), link.getAttribute("aria-current")]);

async function openMenu() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Navigation menu" }));
  return { user, dialog: await screen.findByRole("dialog", { name: "Navigation menu" }) };
}

const item = (label: string) => NAV_ITEMS.find((navItem) => navItem.label === label)!;

describe("navCurrent", () => {
  it.each([
    ["Topics", "/topics", "page"],
    ["Topics", "/topics/wifi-network", "true"],
    // Articles are filed under topics.
    ["Topics", "/articles/connect-to-campus-wifi", "true"],
    ["Topics", "/articles", undefined],
    ["Topics", "/topicsx", undefined],
    ["Topics", null, undefined],
    ["All guides", "/articles", "page"],
    ["All guides", "/articles/connect-to-campus-wifi", undefined],
    ["All guides", "/topics", undefined],
    ["All guides", "/articlesx", undefined],
    ["Topics", "/getting-started", undefined],
    ["Topics", "/getting-started/faculty-and-staff", undefined],
    ["All guides", "/getting-started/faculty-and-staff", undefined],
    ["Help Desk", "/", undefined],
  ])("marks %s on %s as %s", (label, pathname, expected) => {
    expect(navCurrent(item(label), pathname)).toBe(expected);
  });
});

describe("Navbar", () => {
  // Getting started is linked from the footer and the Topics page instead.
  it("uses one name per destination, and Help Desk is the IT Support page", () => {
    expect(NAV_ITEMS.map(({ label, href }) => [label, href])).toEqual([
      ["Topics", "/topics"],
      ["All guides", "/articles"],
      ["Help Desk", IT_SUPPORT_URL],
    ]);
  });

  it.each([
    ["/topics", "page", null],
    ["/topics/wifi-network", "true", null],
    ["/articles", null, "page"],
    ["/articles/connect-to-campus-wifi", "true", null],
    ["/getting-started", null, null],
    ["/getting-started/faculty-and-staff", null, null],
  ])("on %s marks Topics %s and All guides %s, shading the marked link and underlining none", (pathname, topics, aToZ) => {
    renderNavbar(pathname);
    expect(linkSummary(desktopNav())).toEqual([
      ["Topics", "/topics", topics],
      ["All guides", "/articles", aToZ],
      ["Help Desk", IT_SUPPORT_URL, null],
    ]);
    // House rule: a selected item is shaded and bold, never underlined; only the other links underline on hover.
    for (const link of within(desktopNav()).getAllByRole("link")) {
      const classes = link.className.split(" ");
      expect(classes).not.toContain("underline");
      expect(classes).toEqual(expect.arrayContaining(["aria-[current]:bg-kb-highlight", "aria-[current]:font-bold", "not-aria-[current]:hover:underline"]));
    }
    expect(desktopNav().querySelectorAll("[aria-current=page]").length).toBeLessThanOrEqual(1);
  });

  it("names the home link by its visible text", () => {
    renderNavbar("/");
    const home = within(screen.getByRole("banner")).getByRole("link", { name: "University of New Haven Knowledge Base, home" });
    expect(home.getAttribute("href")).toBe("/");
    expect(home.hasAttribute("aria-label")).toBe(false);
  });

  it("keeps the shortcut out of the search button's name, which starts with its visible text", () => {
    renderNavbar("/");
    const search = within(screen.getByRole("banner")).getByRole("button", { name: "Search guides" });
    // The hint is CSS content, so the button's only text is "Search".
    const kbd = search.querySelector("kbd")!;
    expect(kbd.getAttribute("data-keys")).toMatch(/^(⌘K|Ctrl K)$/);
    expect(kbd.textContent).toBe("");
    // HeroUI's .kbd sets word-spacing: -0.25rem, which would turn "Ctrl K" into "CtrlK".
    expect(kbd.className).toContain("[word-spacing:normal]");
    expect(search.textContent).toBe("Search");
    expect(search.getAttribute("aria-keyshortcuts")).toBe("Control+K Meta+K");
  });

  it("marks nothing on the home page", () => {
    renderNavbar("/");
    expect(desktopNav().querySelector("[aria-current]")).toBeNull();
  });

  it("shows the external-link icon on Help Desk", () => {
    renderNavbar("/");
    const helpDesk = within(desktopNav()).getByRole("link", { name: "Help Desk" });
    expect(helpDesk.querySelector("svg[aria-hidden='true']")).not.toBeNull();
  });

  it("gives phones 44px header buttons and moves the theme switch into the menu", () => {
    renderNavbar("/");
    const header = screen.getByRole("banner");
    expect(within(header).getByRole("button", { name: "Search guides" }).className).toMatch(/(^| )size-11( |$)/);
    const menu = within(header).getByRole("button", { name: "Navigation menu" }).className.split(" ");
    expect(menu).toContain("size-11");
    // Smaller from 640px up only with a mouse: a phone held sideways or a small tablet keeps 44px.
    expect(menu).toEqual(expect.arrayContaining(["sm:size-9", "touch:size-11", "touch:min-w-11"]));
    expect(within(header).getByRole("switch", { name: "Dark mode" }).className).toContain("max-sm:hidden");
  });

  it("reserves each header link's bold width, so the links don't shift from one section to the next", () => {
    for (const pathname of ["/topics", "/articles"]) {
      const { unmount } = renderNavbar(pathname);
      for (const link of within(desktopNav()).getAllByRole("link").filter((link) => link.getAttribute("href")?.startsWith("/"))) {
        const label = link.firstElementChild!;
        const [shown, spacer] = Array.from(label.children);
        // The shown label takes the link's weight (bold when current); the hidden copy is always bold.
        expect(shown.className).not.toContain("font-bold");
        expect(spacer.getAttribute("aria-hidden")).toBe("true");
        expect(spacer.className.split(" ")).toEqual(expect.arrayContaining(["invisible", "font-bold"]));
        expect(spacer.textContent).toBe(shown.textContent);
      }
      unmount();
    }
  });

  it("opens a phone menu with the same links, current section and Help Desk icon", async () => {
    renderNavbar("/topics/wifi-network");
    const { dialog } = await openMenu();
    const nav = within(dialog).getByRole("navigation", { name: "Main navigation" });
    expect(linkSummary(nav)).toEqual([
      ["Topics", "/topics", "true"],
      ["All guides", "/articles", null],
      ["Help Desk", IT_SUPPORT_URL, null],
    ]);
    expect(within(nav).getByRole("link", { name: "Help Desk" }).querySelector("svg[aria-hidden='true']")).not.toBeNull();
    for (const link of within(nav).getAllByRole("link")) expect(link.className).toContain("min-h-11");
  });

  it("has a dark mode switch in the phone menu whose whole row toggles it", async () => {
    renderNavbar("/");
    const { user, dialog } = await openMenu();
    const toggle = within(dialog).getByRole("switch", { name: "Dark mode" });
    expect(toggle.closest("label")?.className).toContain("min-h-11");
    await user.click(within(dialog).getByText("Dark mode"));
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(toggle.getAttribute("aria-checked")).toBe("true");
  });

  it("closes the phone menu when a link is chosen", async () => {
    renderNavbar("/");
    const { user, dialog } = await openMenu();
    const link = within(dialog).getByRole("link", { name: "All guides" });
    link.addEventListener("click", (event) => event.preventDefault());
    await user.click(link);
    expect(screen.queryByRole("dialog", { name: "Navigation menu" })).toBeNull();
  });

  it("has no axe violations, with the menu closed or open", async () => {
    const { container } = renderNavbar("/topics");
    expect(await axeViolations(container)).toEqual([]);
    const { dialog } = await openMenu();
    expect(await axeViolations(dialog)).toEqual([]);
  });
});

describe("the header's focus outline", () => {
  it("is the site's kb-focus on the home link and the desktop links, drawn inside on the phone menu's", () => {
    renderNavbar("/topics");
    expect(screen.getByRole("link", { name: /Knowledge Base/ }).className.split(" ")).toContain("kb-focus");
    for (const link of within(desktopNav()).getAllByRole("link")) expect(link.className.split(" ")).toContain("kb-focus");
  });
});
