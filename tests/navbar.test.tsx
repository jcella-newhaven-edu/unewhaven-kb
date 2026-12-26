import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { NAV_ITEMS, NavbarView, navCurrent } from "@/components/Navbar";
import { SearchProvider } from "@/components/SearchDialog";
import { IT_SUPPORT_URL } from "@/lib/site-links";
import { axeViolations } from "./axe";

const query = vi.hoisted(() => ({ search: "" }));
const router = vi.hoisted(() => ({
  push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn(),
}));

vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => router,
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(query.search),
}));
vi.mock("@/app/search/actions", () => ({ submitSearch: vi.fn() }));

function renderNavbar(pathname: string | null) {
  return render(<SearchProvider><NavbarView pathname={pathname} /></SearchProvider>);
}

const desktopNav = () => within(screen.getByRole("banner")).getByRole("navigation", { name: "Main navigation" });
const linkSummary = (nav: HTMLElement) => within(nav).getAllByRole("link")
  .map((link) => [link.textContent?.trim(), link.getAttribute("href"), link.getAttribute("aria-current")]);

async function openMenu() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Navigation menu" }));
  return { user, dialog: await screen.findByRole("dialog", { name: "Navigation menu" }) };
}

describe("navCurrent", () => {
  it.each([
    ["/topics", "/topics", "page"],
    ["/topics", "/topics/wifi-network", "true"],
    ["/articles", "/articles", "page"],
    ["/articles", "/articles/connect-to-campus-wifi", "true"],
    ["/topics", "/topicsx", undefined],
    ["/topics", "/articles", undefined],
    ["/topics", null, undefined],
    [IT_SUPPORT_URL, "/", undefined],
  ])("marks %s on %s as %s", (href, pathname, expected) => {
    expect(navCurrent(href, pathname)).toBe(expected);
  });

  it("marks a section's page narrowed to a topic as inside the section, not the page itself", () => {
    expect(navCurrent("/articles", "/articles", "printing")).toBe("true");
    expect(navCurrent("/articles", "/articles", "")).toBe("page");
    expect(navCurrent("/topics", "/articles", "printing")).toBeUndefined();
  });
});

describe("Navbar", () => {
  it("uses one name per destination, and Help Desk is the IT Support page", () => {
    expect(NAV_ITEMS.map(({ label, href }) => [label, href])).toEqual([
      ["Topics", "/topics"],
      ["All guides", "/articles"],
      ["Help Desk", IT_SUPPORT_URL],
    ]);
  });

  it("shows every item in the desktop nav, marking the section you're in", () => {
    renderNavbar("/articles/connect-to-campus-wifi");
    expect(linkSummary(desktopNav())).toEqual([
      ["Topics", "/topics", null],
      ["All guides", "/articles", "true"],
      ["Help Desk", IT_SUPPORT_URL, null],
    ]);
  });

  it("marks a section's own page as the current page", () => {
    renderNavbar("/topics");
    expect(within(desktopNav()).getByRole("link", { name: "Topics" }).getAttribute("aria-current")).toBe("page");
  });

  it("marks All guides as the section, underlined, when it's narrowed to a topic", () => {
    query.search = "topic=printing";
    try {
      renderNavbar("/articles");
      const link = within(desktopNav()).getByRole("link", { name: "All guides" });
      expect(link.getAttribute("aria-current")).toBe("true");
      expect(link.className).toContain("underline");
    } finally {
      query.search = "";
    }
  });

  it.each(["topic=", "utm_source=newsletter", "topic=&utm_source=newsletter"])(
    "keeps All guides as the current page when the query doesn't narrow it (?%s)",
    (search) => {
      query.search = search;
      try {
        renderNavbar("/articles");
        expect(within(desktopNav()).getByRole("link", { name: "All guides" }).getAttribute("aria-current")).toBe("page");
      } finally {
        query.search = "";
      }
    },
  );

  it("doesn't read ?topic= on Topics, which it doesn't narrow", () => {
    query.search = "topic=printing";
    try {
      renderNavbar("/topics");
      expect(within(desktopNav()).getByRole("link", { name: "Topics" }).getAttribute("aria-current")).toBe("page");
    } finally {
      query.search = "";
    }
  });

  it("names the home link by its visible text", () => {
    renderNavbar("/");
    const home = within(screen.getByRole("banner")).getByRole("link", { name: "University of New Haven Knowledge Base, home" });
    expect(home.getAttribute("href")).toBe("/");
    expect(home.hasAttribute("aria-label")).toBe(false);
  });

  it("keeps the shortcut out of the search button's name, which starts with its visible text", () => {
    renderNavbar("/");
    const search = within(screen.getByRole("banner")).getByRole("button", { name: "Search articles" });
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
    expect(within(header).getByRole("button", { name: "Search articles" }).className).toMatch(/(^| )size-11( |$)/);
    expect(within(header).getByRole("button", { name: "Navigation menu" }).className).toMatch(/(^| )size-11( |$)/);
    expect(within(header).getByRole("switch", { name: "Dark mode" }).className).toContain("max-sm:hidden");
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
