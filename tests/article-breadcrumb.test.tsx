import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import ArticleBreadcrumb from "@/components/ArticleBreadcrumb";
import PageBreadcrumbs from "@/components/PageBreadcrumbs";
import TopicsBreadcrumbs from "@/app/topics/topics-breadcrumbs";
import { axeViolations } from "./axe";

const trail = [
  { slug: "accounts-passwords", title: "Accounts & Passwords" },
  { slug: "multi-factor", title: "Multi-factor authentication" },
];

function crumbs() {
  const nav = screen.getByRole("navigation", { name: "Breadcrumbs" });
  return within(within(nav).getByRole("list")).getAllByRole("listitem");
}

describe("ArticleBreadcrumb", () => {
  it("lists Home, the topics and then the article as the current page, at every width", () => {
    render(<ArticleBreadcrumb trail={trail} title="Set up multi-factor sign-in" />);
    const items = crumbs();
    expect(items.map((item) => item.textContent)).toEqual([
      "Home",
      "Accounts & Passwords",
      "Multi-factor authentication",
      "Set up multi-factor sign-in",
    ]);
    expect(items.slice(0, -1).map((item) => within(item).getByRole("link").getAttribute("href"))).toEqual([
      "/",
      "/topics/accounts-passwords",
      "/topics/multi-factor",
    ]);
    const current = items.at(-1)!.querySelector("[aria-current=page]");
    expect(current?.textContent).toBe("Set up multi-factor sign-in");
    expect(current?.hasAttribute("href")).toBe(false);
    // One trail for every width: no phone-only back link, and the list isn't hidden on phones.
    expect(screen.queryByRole("link", { name: /Back to/ })).toBeNull();
    expect(screen.getByRole("list").className).not.toMatch(/hidden/);
  });

  it("is HeroUI's Breadcrumbs, the same as a topic page's", () => {
    render(<ArticleBreadcrumb trail={trail} title="Set up multi-factor sign-in" />);
    expect(screen.getByRole("list").className).toContain("breadcrumbs");
    expect(crumbs().every((item) => item.className.includes("breadcrumbs__item"))).toBe(true);
  });

  it("goes from Home straight to the article when it has no topic", () => {
    render(<ArticleBreadcrumb trail={[]} title="Orphan guide" />);
    expect(crumbs().map((item) => item.textContent)).toEqual(["Home", "Orphan guide"]);
  });

  it("has no axe violations", async () => {
    const { container } = render(<main><ArticleBreadcrumb trail={trail} title="Set up multi-factor sign-in" /></main>);
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("PageBreadcrumbs", () => {
  it("puts each separator after its crumb, so a wrapped trail never starts a line with one", () => {
    render(<TopicsBreadcrumbs trail={[{ slug: "network", title: "Network" }, { slug: "wifi", title: "Wi-Fi" }]} />);
    const items = crumbs();
    expect(items.map((item) => item.textContent)).toEqual(["Home", "Topics", "Network", "Wi-Fi"]);
    // Every crumb but the current page ends with its chevron, so the two move to the next line
    // together; each item is the crumb's link and nothing else.
    expect(items.map((item) => item.querySelector("svg") !== null)).toEqual([true, true, true, false]);
    for (const item of items) {
      expect(item.children).toHaveLength(1);
      expect(item.firstElementChild?.classList.contains("breadcrumbs__link")).toBe(true);
    }
    for (const item of items.slice(0, -1)) {
      const link = item.querySelector(".breadcrumbs__link")!;
      // The chevron ends the crumb's one run of text, so when a long crumb wraps inside itself the
      // chevron follows its last word instead of standing at the far edge of the line. It's in a
      // span that joins it to that word (a word joiner before it, as a pseudo-element, so it isn't
      // in the text) and is hidden from screen readers, so the link is named by the crumb alone.
      const run = link.firstElementChild!;
      expect(link.children).toHaveLength(1);
      expect(run.lastElementChild?.tagName.toLowerCase()).toBe("span");
      const joined = run.lastElementChild!;
      expect(joined.getAttribute("aria-hidden")).toBe("true");
      expect(joined.className.split(" ")).toContain("kb-join-previous");
      expect(joined.textContent).toBe("");
      const separator = joined.firstElementChild!;
      expect(separator.tagName.toLowerCase()).toBe("svg");
      expect(separator.getAttribute("data-slot")).toBe("breadcrumbs-separator");
      expect(separator.getAttribute("class")!.split(" ")).toEqual(expect.arrayContaining(["inline-block", "align-middle"]));
      expect(link.textContent).toBe(item.textContent);
      expect(within(item).getByRole("link").textContent).toBe(item.textContent);
    }
    // The current page stays the last item.
    expect(items.at(-1)!.querySelector("[aria-current=page]")?.textContent).toBe("Wi-Fi");
    // Whole items wrap: the list wraps, and an item only shrinks (and wraps inside) when it and its
    // chevron are longer than a line on their own.
    expect(screen.getByRole("list").className).toContain("flex-wrap");
    for (const item of items) expect(item.className.split(" ")).toEqual(expect.arrayContaining(["min-w-0", "shrink"]));
  });

  it("draws no separator when the trail is a single crumb", () => {
    render(<PageBreadcrumbs items={[{ label: "Home" }]} />);
    expect(screen.getByRole("list").querySelector("svg")).toBeNull();
  });

  it("makes the links 44px tall on phones and touch screens, keeping the trail's first line and the gap under it where they were", () => {
    render(<PageBreadcrumbs items={[{ label: "Home", href: "/" }, { label: "Search" }]} />);
    const list = screen.getByRole("list").className.split(" ");
    expect(list).toEqual(expect.arrayContaining(["touch:-my-3", "touch:gap-y-0"]));
    // Every crumb, the current page's as well, has the same 12px above and below its text, so the
    // trail's last row always has room under it for the negative margin to take back, however it wraps.
    const crumbs = screen.getByRole("list").querySelectorAll(".breadcrumbs__link");
    expect(crumbs).toHaveLength(2);
    for (const crumb of crumbs) expect(crumb.className.split(" ")).toContain("touch:py-3");
  });

  it("stops a long current page at two lines, since the heading under it shows the whole title", () => {
    const title = "Post final grades in the portal at the end of a term, including late changes and incomplete marks";
    render(<ArticleBreadcrumb trail={trail} title={title} />);
    const current = screen.getByRole("list").querySelector("[aria-current=page]")!;
    expect(current.textContent).toBe(title);
    expect(current.querySelector(".line-clamp-2")?.textContent).toBe(title);
    // The links above it are never cut short.
    for (const link of screen.getByRole("list").querySelectorAll("a")) expect(link.querySelector(".line-clamp-2")).toBeNull();
  });

  it("leaves the same room under the trail as a topic page's on phones, and a little more from the tablet width", () => {
    render(<ArticleBreadcrumb trail={trail} title="Set up multi-factor sign-in" />);
    const nav = screen.getByRole("navigation", { name: "Breadcrumbs" }).className.split(" ");
    expect(nav).toEqual(expect.arrayContaining(["mb-6", "tablet:mb-7"]));
  });
});
