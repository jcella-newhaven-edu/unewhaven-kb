import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import AllGuides, { ALL_GUIDES_HEADING_ID } from "@/app/articles/all-guides";
import GuidesBreadcrumbs from "@/app/articles/guides-breadcrumbs";
import { groupGuides } from "@/app/articles/guide-groups";
import { axeViolations } from "./axe";

const tree = [
  {
    slug: "accounts",
    title: "Accounts & Passwords",
    icon: "key",
    description: "Sign in, reset your password and set up multi-factor authentication.",
    subtopics: [
      { slug: "mfa", title: "Multi-factor authentication", icon: "shield-check", description: "" },
      { slug: "resets", title: "Password resets", icon: "key", description: "Forgot your password, or it expired? Start here." },
    ],
  },
  { slug: "printing", title: "Printing", icon: "printer", description: "", subtopics: [] },
  { slug: "unused", title: "Unused", icon: "cloud", description: "", subtopics: [] },
];
const guides = [
  { slug: "add-printer", title: "Add a campus printer", topicSlugs: ["printing"] },
  { slug: "approve", title: "Approve a sign-in request", topicSlugs: ["mfa"] },
  { slug: "choose-password", title: "Choose a strong password", topicSlugs: ["accounts"] },
  { slug: "lost", title: "Lost guide", topicSlugs: ["deleted-topic"] },
  { slug: "print-code", title: "Print with a sign-in code", topicSlugs: ["printing", "mfa"] },
  { slug: "reset", title: "Reset a forgotten password", topicSlugs: ["resets"] },
];
const groups = groupGuides(tree, guides);

const pageAt = (selectedSlug?: string) => (
  <main><h1 id={ALL_GUIDES_HEADING_ID} tabIndex={-1}>All guides</h1><AllGuides groups={groups} selectedSlug={selectedSlug} /></main>
);
const page = (selectedSlug?: string) => render(pageAt(selectedSlug));
const liveRegion = (container: HTMLElement) => container.querySelector<HTMLElement>("[aria-live=polite]")!;
const sidebar = () => screen.getByRole("navigation", { name: "Topics" });
const picker = () => screen.getByRole("navigation", { name: "Choose a topic" });
const hrefs = (links: HTMLElement[]) => links.map((link) => link.getAttribute("href"));
/** [href, aria-current] for every link in a navigation region that has aria-current. */
const marked = (nav: HTMLElement) => within(nav).getAllByRole("link")
  .filter((link) => link.hasAttribute("aria-current"))
  .map((link) => [link.getAttribute("href"), link.getAttribute("aria-current")]);
const classesOf = (el: Element) => el.className.split(/\s+/);

describe("AllGuides", () => {
  it("lists every guide under topic and subtopic headings, leaving out empty topics", () => {
    page();
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Topics",
      "Accounts & Passwords",
      "Printing",
      "Other guides",
    ]);
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "Multi-factor authentication22 guides",
      "Password resets11 guide",
    ]);
    const accounts = screen.getByRole("region", { name: "Accounts & Passwords" });
    expect(within(accounts).getByText("4 guides")).toBeTruthy();
    expect(hrefs(within(accounts).getAllByRole("link"))).toEqual([
      "/articles?topic=accounts", // Only this topic
      "/articles/choose-password",
      "/articles?topic=mfa",
      "/articles/approve",
      "/articles/print-code",
      "/articles?topic=resets",
      "/articles/reset",
    ]);
    expect(within(accounts).getByRole("link", { name: "Only this topic: Accounts & Passwords" })).toBeTruthy();
    // The guide in two topics is listed in both; the guide whose topic is gone is still listed.
    expect(within(screen.getByRole("region", { name: "Printing" })).getByRole("link", { name: "Print with a sign-in code" })).toBeTruthy();
    expect(hrefs(within(screen.getByRole("region", { name: "Other guides" })).getAllByRole("link"))).toEqual(["/articles/lost"]);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("has a topic list with counts that marks All guides as current", () => {
    page();
    const links = within(sidebar()).getAllByRole("link");
    // Only the chosen topic shows its subtopics in the sidebar; with none chosen, none do.
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["All guides66 guides", "/articles"],
      ["Accounts & Passwords44 guides", "/articles?topic=accounts"],
      ["Printing22 guides", "/articles?topic=printing"],
    ]);
    expect(links.filter((link) => link.getAttribute("aria-current") === "page")).toEqual([links[0]]);
    // The phone picker names the current choice and lists every subtopic.
    expect(screen.getByText("Showing").closest("summary")?.textContent).toBe("ShowingAll guides (6)ChangeClose");
    expect(hrefs(within(picker()).getAllByRole("link"))).toEqual([
      "/articles", "/articles?topic=accounts", "/articles?topic=mfa", "/articles?topic=resets", "/articles?topic=printing",
    ]);
  });

  it("narrows to one topic, grouped by subtopic", () => {
    page("accounts");
    expect(screen.getByRole("heading", { level: 2, name: "Accounts & Passwords" })).toBeTruthy();
    expect(screen.getByText("Sign in, reset your password and set up multi-factor authentication.")).toBeTruthy();
    // Phones hide the count line: the picker right above shows the count.
    expect(classesOf(screen.getByText("4 guides · 2 subtopics"))).toContain("max-[49.375rem]:hidden");
    // The breadcrumb links back now, so the list itself starts with the guides.
    expect(hrefs(within(screen.getByRole("region", { name: "Accounts & Passwords" })).getAllByRole("link"))[0]).toBe("/articles/choose-password");
    expect(screen.queryByRole("heading", { name: "Printing" })).toBeNull();
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "Multi-factor authentication22 guides",
      "Password resets11 guide",
    ]);
    expect(marked(sidebar())).toEqual([["/articles?topic=accounts", "page"]]);
    expect(marked(picker())).toEqual([["/articles?topic=accounts", "page"]]);
    // The chosen topic's subtopics open in the sidebar.
    expect(within(sidebar()).getByRole("list", { name: "Accounts & Passwords subtopics" })).toBeTruthy();
    expect(screen.getByText("Showing").closest("summary")?.textContent).toContain("Accounts & Passwords (4)");
  });

  it("narrows to one subtopic, marking it as the page and its topic as the section", () => {
    page("mfa");
    expect(screen.getByRole("heading", { level: 2, name: "Multi-factor authentication" })).toBeTruthy();
    expect(screen.getByText("2 guides in Accounts & Passwords")).toBeTruthy();
    const region = screen.getByRole("region", { name: "Multi-factor authentication" });
    expect(hrefs(within(region).getAllByRole("link"))).toEqual(["/articles/approve", "/articles/print-code"]);
    // A subtopic with no description shows none.
    expect(region.querySelectorAll("p")).toHaveLength(1);
    for (const nav of [sidebar(), picker()]) {
      expect(marked(nav)).toEqual([["/articles?topic=accounts", "true"], ["/articles?topic=mfa", "page"]]);
    }
  });

  it("shows a subtopic's description", () => {
    page("resets");
    const region = screen.getByRole("region", { name: "Password resets" });
    expect(within(region).getByText("Forgot your password, or it expired? Start here.")).toBeTruthy();
    expect(within(region).getByText("1 guide in Accounts & Passwords")).toBeTruthy();
  });

  it("shows an empty topic someone links to", () => {
    page("unused");
    expect(screen.getByRole("heading", { level: 2, name: "Unused" })).toBeTruthy();
    expect(screen.getByText("No guides published here yet.")).toBeTruthy();
    expect(within(sidebar()).getByRole("link", { current: "page" }).getAttribute("href")).toBe("/articles?topic=unused");
  });

  it("says so and shows every guide for a topic that doesn't exist", () => {
    page("no-such-topic");
    expect(screen.getByRole("status").textContent).toBe("There’s no topic called “no-such-topic”, so every guide is shown.");
    expect(screen.getByRole("region", { name: "Accounts & Passwords" })).toBeTruthy();
    expect(within(sidebar()).getByRole("link", { current: "page" }).getAttribute("href")).toBe("/articles");
  });

  it("says when nothing is published", () => {
    render(<AllGuides groups={groupGuides(tree, [])} />);
    expect(screen.getByText("No guides published yet.")).toBeTruthy();
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("gives Other guides a heading id that a topic called \"other\" can't share", async () => {
    const withOther = groupGuides(
      [...tree, { slug: "other", title: "Other", icon: "cloud", description: "", subtopics: [] }],
      [...guides, { slug: "misc", title: "Miscellaneous guide", topicSlugs: ["other"] }],
    );
    const { container } = render(<main><h1>All guides</h1><AllGuides groups={withOther} /></main>);
    const ids = [...container.querySelectorAll("[id]")].map((el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(hrefs(within(screen.getByRole("region", { name: "Other" })).getAllByRole("link"))).toEqual([
      "/articles?topic=other", "/articles/misc",
    ]);
    expect(hrefs(within(screen.getByRole("region", { name: "Other guides" })).getAllByRole("link"))).toEqual(["/articles/lost"]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("closes the phone picker after a choice", () => {
    const { container, rerender } = page();
    const details = () => container.querySelector("details")!;
    details().open = true;
    // A client-side navigation re-renders the page with the new ?topic= value.
    rerender(<main><h1>All guides</h1><AllGuides groups={groups} selectedSlug="printing" /></main>);
    expect(details().open).toBe(false);
    expect(screen.getByText("Showing").closest("summary")?.textContent).toContain("Printing (2)");
  });

  it("announces a new choice, but not the page as first loaded", () => {
    const { container, rerender } = page();
    expect(liveRegion(container).textContent).toBe("");
    expect(liveRegion(container).getAttribute("aria-atomic")).toBe("true");
    rerender(pageAt("printing"));
    expect(liveRegion(container).textContent).toBe("Showing Printing: 2 guides");
    rerender(pageAt("resets"));
    expect(liveRegion(container).textContent).toBe("Showing Password resets in Accounts & Passwords: 1 guide");
    rerender(pageAt("nope"));
    expect(liveRegion(container).textContent).toBe("There’s no topic called “nope”, so every guide is shown: 6 guides");
    rerender(pageAt());
    expect(liveRegion(container).textContent).toBe("Showing all guides: 6 guides");
  });

  it("says nothing on a first load with a topic chosen", () => {
    const { container } = page("printing");
    expect(liveRegion(container).textContent).toBe("");
    expect(document.activeElement).toBe(document.body);
  });

  it("moves focus to the new heading when the chosen link went away with the old list", () => {
    const { rerender } = page();
    // The phone picker remounts after a choice, so the link that was chosen is gone.
    expect(document.activeElement).toBe(document.body);
    rerender(pageAt("printing"));
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: "Printing" }));
    // Back to every guide: the chosen topic's heading is gone too, so the H1 takes focus.
    (document.activeElement as HTMLElement).blur();
    rerender(pageAt());
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "All guides" }));
  });

  it("still rescues focus when the chosen link goes away a moment after the list, as the breadcrumb can", () => {
    vi.useFakeTimers();
    try {
      const { rerender } = page("printing");
      const crumb = document.createElement("a");
      crumb.href = "/articles";
      document.body.append(crumb);
      crumb.focus();
      rerender(pageAt());
      expect(document.activeElement).toBe(crumb);
      crumb.remove();
      vi.advanceTimersByTime(60);
      expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "All guides" }));
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaves focus on a sidebar link, which stays put after a choice", () => {
    const { rerender } = page();
    within(sidebar()).getByRole("link", { name: /^Printing/ }).focus();
    rerender(pageAt("printing"));
    expect(document.activeElement).toBe(within(sidebar()).getByRole("link", { name: /^Printing/ }));
  });

  it("keeps Only this topic on small phones as a 44px chevron with the same name", () => {
    page();
    const only = within(screen.getByRole("region", { name: "Printing" })).getByRole("link", { name: "Only this topic: Printing" });
    expect(classesOf(only)).not.toContain("max-[33.125rem]:hidden");
    expect(classesOf(only)).toEqual(expect.arrayContaining(["max-[33.125rem]:size-11", "pointer-coarse:min-h-11"]));
    expect(classesOf(within(only).getByText("Only this topic"))).toContain("max-[33.125rem]:sr-only");
  });

  it("gives every link a 44px target on touch screens of any width", () => {
    page();
    const accounts = screen.getByRole("region", { name: "Accounts & Passwords" });
    const touchSized = [
      ...within(sidebar()).getAllByRole("link"),
      ...within(picker()).getAllByRole("link"),
      within(accounts).getByRole("link", { name: "Only this topic: Accounts & Passwords" }),
      within(accounts).getByRole("link", { name: "Choose a strong password" }),
    ];
    for (const link of touchSized) expect(classesOf(link)).toContain("pointer-coarse:min-h-11");
    // Subtopic heading links are inline, so padding makes their target 44px tall.
    expect(classesOf(within(accounts).getByRole("link", { name: "Password resets" }))).toContain("pointer-coarse:py-3");
  });

  it.each([undefined, "accounts", "mfa", "nope"])("has no axe violations (topic %s)", async (slug) => {
    const { container } = page(slug);
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("GuidesBreadcrumbs", () => {
  const items = () => within(screen.getByRole("navigation", { name: "Breadcrumbs" })).getAllByRole("listitem")
    .map((item) => {
      const link = within(item).queryByRole("link");
      return [item.textContent, link?.getAttribute("href") ?? null];
    });
  const currentItem = () => screen.getByRole("navigation", { name: "Breadcrumbs" }).querySelector("[aria-current=page]")?.textContent;

  it("ends at All guides with no topic chosen", () => {
    render(<GuidesBreadcrumbs />);
    expect(items()).toEqual([["Home", "/"], ["All guides", null]]);
    expect(currentItem()).toBe("All guides");
  });

  it("adds the chosen topic, with All guides as a link", () => {
    render(<GuidesBreadcrumbs trail={[{ slug: "accounts", title: "Accounts & Passwords" }]} />);
    expect(items()).toEqual([["Home", "/"], ["All guides", "/articles"], ["Accounts & Passwords", null]]);
    expect(currentItem()).toBe("Accounts & Passwords");
  });

  it("drops the focus ring when the focused All guides link turns into the current page", async () => {
    const { rerender } = render(<GuidesBreadcrumbs trail={[{ slug: "accounts", title: "Accounts & Passwords" }]} />);
    const allGuides = () => within(screen.getByRole("navigation", { name: "Breadcrumbs" })).getByText("All guides");
    const user = userEvent.setup();
    await user.tab();
    await user.tab();
    expect(allGuides().hasAttribute("data-focus-visible")).toBe(true);
    rerender(<GuidesBreadcrumbs />);
    // Reused, the crumb would keep React Aria's focus ring from the link that was activated.
    expect(allGuides().getAttribute("aria-current")).toBe("page");
    expect(allGuides().hasAttribute("data-focus-visible")).toBe(false);
  });

  it("gives its links a 44px target on phones and touch screens without moving the row", () => {
    render(<GuidesBreadcrumbs trail={[{ slug: "accounts", title: "Accounts & Passwords" }]} />);
    const list = screen.getByRole("navigation", { name: "Breadcrumbs" }).querySelector("ol")!;
    expect(classesOf(list)).toEqual(expect.arrayContaining([
      "pointer-coarse:[&_a]:min-h-11", "max-[49.375rem]:[&_a]:min-h-11", "pointer-coarse:-my-3", "max-[49.375rem]:-my-3", "flex-wrap",
    ]));
  });

  it("puts a subtopic after its topic, which links to the topic's list", async () => {
    const { container } = render(
      <main><GuidesBreadcrumbs trail={[{ slug: "accounts", title: "Accounts & Passwords" }, { slug: "resets", title: "Password resets" }]} /></main>,
    );
    expect(items()).toEqual([
      ["Home", "/"], ["All guides", "/articles"], ["Accounts & Passwords", "/articles?topic=accounts"], ["Password resets", null],
    ]);
    expect(currentItem()).toBe("Password resets");
    expect(await axeViolations(container)).toEqual([]);
  });
});
