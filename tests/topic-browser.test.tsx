import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { groupGuides } from "@/app/topics/guide-groups";
import TopicBrowser, { TOPICS_HEADING_ID } from "@/app/topics/topic-browser";
import TopicsBreadcrumbs from "@/app/topics/topics-breadcrumbs";
import LinkChoiceRecorder from "@/components/LinkChoice";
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
const trails: Record<string, { slug: string; title: string }[]> = {
  accounts: [{ slug: "accounts", title: "Accounts & Passwords" }],
  printing: [{ slug: "printing", title: "Printing" }],
  mfa: [{ slug: "accounts", title: "Accounts & Passwords" }, { slug: "mfa", title: "Multi-factor authentication" }],
  resets: [{ slug: "accounts", title: "Accounts & Passwords" }, { slug: "resets", title: "Password resets" }],
  unused: [{ slug: "unused", title: "Unused" }],
};

/** As app/topics/page.tsx and app/topics/[topic]/page.tsx put it together. */
const pageAt = (slug?: string, data = groups) => slug ? (
  <main><TopicsBreadcrumbs trail={trails[slug]} /><TopicBrowser groups={data} selectedSlug={slug} /></main>
) : (
  <main><TopicsBreadcrumbs /><h1 id={TOPICS_HEADING_ID} tabIndex={-1}>Topics</h1><TopicBrowser groups={data} /></main>
);
const page = (slug?: string) => render(pageAt(slug));
// The wide-screen sidebar and the phone picker share the name "Choose a topic"; CSS shows one at a
// time. The picker is HeroUI's Disclosure, closed at first, so its list is hidden until it opens.
const topicNavs = () => screen.getAllByRole("navigation", { name: "Choose a topic", hidden: true });
const inPicker = (el: Element) => el.closest("[data-slot='disclosure']") !== null;
const sidebar = () => topicNavs().find((nav) => !inPicker(nav))!;
const picker = () => topicNavs().find(inPicker)!;
const pickerButton = () => screen.getByText("Showing").closest("button")!;
const hrefs = (links: HTMLElement[]) => links.map((link) => link.getAttribute("href"));
/** [href, aria-current] for every link in a navigation region that has aria-current. */
const marked = (nav: HTMLElement) => within(nav).getAllByRole("link", { hidden: true })
  .filter((link) => link.hasAttribute("aria-current"))
  .map((link) => [link.getAttribute("href"), link.getAttribute("aria-current")]);
const classesOf = (el: Element) => el.className.split(/\s+/);
const headings = (level: number) => screen.queryAllByRole("heading", { level }).map((h) => h.textContent);

describe("the Topics page", () => {
  it("lists every guide under topic and subtopic headings, leaving out empty topics", () => {
    page();
    expect(headings(1)).toEqual(["Topics"]);
    expect(headings(2)).toEqual(["Choose a topic", "Accounts & Passwords", "Printing", "Other guides"]);
    expect(headings(3)).toEqual(["Multi-factor authentication22 guides", "Password resets11 guide"]);
    const accounts = screen.getByRole("region", { name: "Accounts & Passwords" });
    expect(within(accounts).getByText("4 guides")).toBeTruthy();
    expect(hrefs(within(accounts).getAllByRole("link"))).toEqual([
      "/topics/accounts", // Only this topic
      "/articles/choose-password",
      "/topics/mfa",
      "/articles/approve",
      "/articles/print-code",
      "/topics/resets",
      "/articles/reset",
    ]);
    expect(within(accounts).getByRole("link", { name: "Only this topic: Accounts & Passwords" })).toBeTruthy();
    // The guide in two topics is listed in both; the guide whose topic is gone is still listed.
    expect(within(screen.getByRole("region", { name: "Printing" })).getByRole("link", { name: "Print with a sign-in code" })).toBeTruthy();
    expect(hrefs(within(screen.getByRole("region", { name: "Other guides" })).getAllByRole("link"))).toEqual(["/articles/lost"]);
  });

  it("has a topic list with counts that marks All topics as current", () => {
    page();
    const links = within(sidebar()).getAllByRole("link");
    // Only the chosen topic shows its subtopics in the sidebar; with none chosen, none do.
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["All topics66 guides", "/topics"],
      ["Accounts & Passwords44 guides", "/topics/accounts"],
      ["Printing22 guides", "/topics/printing"],
    ]);
    expect(marked(sidebar())).toEqual([["/topics", "page"]]);
    // The phone picker, HeroUI's Disclosure as on Search, names the current choice and lists every subtopic.
    expect(pickerButton().textContent).toBe("ShowingAll topics (6)ChangeClose");
    expect(pickerButton().getAttribute("aria-expanded")).toBe("false");
    expect(pickerButton().closest("[data-slot='disclosure']")?.className).toContain("tablet:hidden");
    expect(hrefs(within(picker()).getAllByRole("link", { hidden: true }))).toEqual([
      "/topics", "/topics/accounts", "/topics/mfa", "/topics/resets", "/topics/printing",
    ]);
  });

  it("marks the wide-screen list as the one TopicFocus returns focus to", () => {
    page();
    // Must match TOPIC_NAV_GROUP in topic-focus.tsx, which can't be imported into the server component.
    expect(sidebar().getAttribute("data-link-group")).toBe("topic-nav");
    expect(picker().hasAttribute("data-link-group")).toBe(false);
  });

  it("marks the chosen item by its background and weight only, with no edge bar", () => {
    page("printing");
    const chosen = within(sidebar()).getByRole("link", { current: "page" });
    expect(classesOf(chosen)).toEqual(expect.arrayContaining(["aria-[current=page]:bg-kb-highlight", "aria-[current=page]:font-bold"]));
    expect(chosen.className).not.toMatch(/border-s-|border-l-|before:|shadow-\[inset/);
  });

  it("says when nothing is published", () => {
    render(<TopicBrowser groups={groupGuides(tree, [])} />);
    expect(screen.getByText("No guides published yet.")).toBeTruthy();
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("gives Other guides a heading id that a topic called \"other\" can't share", async () => {
    const withOther = groupGuides(
      [...tree, { slug: "other", title: "Other", icon: "cloud", description: "", subtopics: [] }],
      [...guides, { slug: "misc", title: "Miscellaneous guide", topicSlugs: ["other"] }],
    );
    const { container } = render(pageAt(undefined, withOther));
    const ids = [...container.querySelectorAll("[id]")].map((el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(hrefs(within(screen.getByRole("region", { name: "Other" })).getAllByRole("link"))).toEqual(["/topics/other", "/articles/misc"]);
    expect(hrefs(within(screen.getByRole("region", { name: "Other guides" })).getAllByRole("link"))).toEqual(["/articles/lost"]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("keeps Only this topic on small phones as a 44px chevron with the same name", () => {
    page();
    const only = within(screen.getByRole("region", { name: "Printing" })).getByRole("link", { name: "Only this topic: Printing" });
    expect(classesOf(only)).not.toContain("max-phone:hidden");
    expect(classesOf(only)).toEqual(expect.arrayContaining(["max-phone:size-11", "pointer-coarse:min-h-11"]));
    expect(classesOf(within(only).getByText("Only this topic"))).toContain("max-phone:sr-only");
  });

  it("gives every link a 44px target on phones and tablets of any width", () => {
    page();
    const accounts = screen.getByRole("region", { name: "Accounts & Passwords" });
    const touchSized = [
      ...within(sidebar()).getAllByRole("link"),
      ...within(picker()).getAllByRole("link", { hidden: true }),
      within(accounts).getByRole("link", { name: "Only this topic: Accounts & Passwords" }),
      within(accounts).getByRole("link", { name: "Choose a strong password" }),
    ];
    for (const link of touchSized) expect(classesOf(link)).toEqual(expect.arrayContaining([expect.stringMatching(/^(touch|pointer-coarse):min-h-11$/)]));
    // Subtopic heading links are inline, so padding makes their target 44px tall.
    expect(classesOf(within(accounts).getByRole("link", { name: "Password resets" }))).toContain("pointer-coarse:py-3");
  });
});

describe("a topic's page", () => {
  it("makes the topic's name the H1 and its subtopics H2s, after the topic list", () => {
    page("accounts");
    expect(headings(1)).toEqual(["Accounts & Passwords"]);
    expect(screen.getByRole("heading", { level: 1 }).id).toBe(TOPICS_HEADING_ID);
    expect(headings(2)).toEqual(["Choose a topic", "Multi-factor authentication22 guides", "Password resets11 guide"]);
    expect(headings(3)).toEqual([]);
    expect(screen.getByText("Sign in, reset your password and set up multi-factor authentication.")).toBeTruthy();
    // Phones hide the count line: the picker right below shows the count.
    expect(classesOf(screen.getByText("4 guides · 2 subtopics"))).toContain("max-tablet:hidden");
    // Only this topic's guides, starting with the ones filed on the topic itself.
    const guideLinks = hrefs(screen.getAllByRole("link").filter((link) => link.getAttribute("href")?.startsWith("/articles/")));
    expect(guideLinks).toEqual(["/articles/choose-password", "/articles/approve", "/articles/print-code", "/articles/reset"]);
    expect(screen.queryByRole("heading", { name: "Printing" })).toBeNull();
    expect(marked(sidebar())).toEqual([["/topics/accounts", "page"]]);
    expect(marked(picker())).toEqual([["/topics/accounts", "page"]]);
    // The chosen topic's subtopics open in the sidebar.
    expect(within(sidebar()).getByRole("list", { name: "Accounts & Passwords subtopics" })).toBeTruthy();
    expect(pickerButton().textContent).toContain("Accounts & Passwords (4)");
  });

  it("puts the breadcrumb, then the H1, then the topic list in reading order", () => {
    const { container } = page("accounts");
    const order = [...container.querySelectorAll("nav, h1")].map((el) => el.tagName === "H1" ? "h1" : el.getAttribute("aria-label") ?? el.getAttribute("aria-labelledby"));
    expect(order).toEqual(["Breadcrumbs", "h1", "topic-list-heading", "Choose a topic"]);
  });

  it("shows a subtopic, marking it as the page and its topic as the section", () => {
    page("mfa");
    expect(headings(1)).toEqual(["Multi-factor authentication"]);
    expect(screen.getByText("2 guides in Accounts & Passwords")).toBeTruthy();
    const guideLinks = hrefs(screen.getAllByRole("link").filter((link) => link.getAttribute("href")?.startsWith("/articles/")));
    expect(guideLinks).toEqual(["/articles/approve", "/articles/print-code"]);
    for (const nav of [sidebar(), picker()]) {
      expect(marked(nav)).toEqual([["/topics/accounts", "true"], ["/topics/mfa", "page"]]);
    }
  });

  it("shows a subtopic's description", () => {
    page("resets");
    expect(screen.getByText("Forgot your password, or it expired? Start here.")).toBeTruthy();
    expect(screen.getByText("1 guide in Accounts & Passwords")).toBeTruthy();
  });

  it("shows an empty topic someone links to, even with nothing published", () => {
    page("unused");
    expect(headings(1)).toEqual(["Unused"]);
    expect(screen.getByText("No guides published here yet.")).toBeTruthy();
    expect(within(sidebar()).getByRole("link", { current: "page" }).getAttribute("href")).toBe("/topics/unused");
    render(pageAt("printing", groupGuides(tree, [])));
    expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toContain("Printing");
  });

  it.each([undefined, "accounts", "mfa", "unused"])("has no axe violations (topic %s)", async (slug) => {
    const { container } = page(slug);
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("focus after a choice", () => {
  // Each Topics page is a new page, so a choice unmounts the old one and mounts the next.
  const navigate = (from: ReturnType<typeof page>, slug?: string) => {
    from.unmount();
    window.history.pushState({}, "", slug ? `/topics/${slug}` : "/topics");
    return page(slug);
  };
  const choose = (link: HTMLElement) => {
    link.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(link);
  };

  // jsdom has no layout, so say whether the wide-screen topic list is shown, as a browser would.
  const showTopicList = (shown: boolean) =>
    Object.defineProperty(HTMLElement.prototype, "checkVisibility", { configurable: true, value: () => shown });

  // In the root layout, so it stays mounted from page to page.
  beforeEach(() => {
    render(<LinkChoiceRecorder />);
  });

  afterEach(() => {
    window.history.pushState({}, "", "/");
    delete (HTMLElement.prototype as { checkVisibility?: unknown }).checkVisibility;
  });

  it("leaves focus alone on a first load", () => {
    window.history.pushState({}, "", "/topics/printing");
    page("printing");
    expect(document.activeElement).toBe(document.body);
  });

  it("gives focus to the same link in the new topic list after a sidebar choice", () => {
    showTopicList(true);
    window.history.pushState({}, "", "/topics");
    const first = page();
    choose(within(sidebar()).getByRole("link", { name: /^Printing/ }));
    navigate(first, "printing");
    expect(document.activeElement).toBe(within(sidebar()).getByRole("link", { name: /^Printing/ }));
  });

  it("gives focus to the heading instead if the topic list is hidden, as on phones after the window narrows", () => {
    showTopicList(false);
    window.history.pushState({}, "", "/topics");
    const first = page();
    choose(within(sidebar()).getByRole("link", { name: /^Printing/ }));
    navigate(first, "printing");
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "Printing" }));
  });

  it("gives focus to the new heading after any other link, such as Only this topic or a breadcrumb", () => {
    window.history.pushState({}, "", "/topics");
    const first = page();
    choose(screen.getByRole("link", { name: "Only this topic: Printing" }));
    const second = navigate(first, "printing");
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "Printing" }));

    choose(within(screen.getByRole("navigation", { name: "Breadcrumbs" })).getByRole("link", { name: "Topics" }));
    navigate(second);
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "Topics" }));
  });

  it("leaves focus where it is when it wasn't lost, such as on a header link", () => {
    window.history.pushState({}, "", "/topics");
    const first = page();
    choose(within(sidebar()).getByRole("link", { name: /^Printing/ }));
    const header = document.createElement("a");
    header.href = "/topics/printing";
    document.body.append(header);
    try {
      header.focus();
      navigate(first, "printing");
      expect(document.activeElement).toBe(header);
    } finally {
      header.remove();
    }
  });

  it("ignores a choice that led to another page first, such as an article", () => {
    window.history.pushState({}, "", "/topics");
    const first = page();
    choose(screen.getByRole("link", { name: "Choose a strong password" }));
    first.unmount();
    // Back to a topic page later, without a new choice.
    window.history.pushState({}, "", "/topics/printing");
    page("printing");
    expect(document.activeElement).toBe(document.body);
  });
});

describe("TopicsBreadcrumbs", () => {
  const items = () => within(screen.getByRole("navigation", { name: "Breadcrumbs" })).getAllByRole("listitem")
    .map((item) => {
      const link = within(item).queryByRole("link");
      return [item.textContent, link?.getAttribute("href") ?? null];
    });
  const currentItem = () => screen.getByRole("navigation", { name: "Breadcrumbs" }).querySelector("[aria-current=page]")?.textContent;

  it("ends at Topics on the Topics page", () => {
    render(<TopicsBreadcrumbs />);
    expect(items()).toEqual([["Home", "/"], ["Topics", null]]);
    expect(currentItem()).toBe("Topics");
  });

  it("adds the topic, with Topics as a link", () => {
    render(<TopicsBreadcrumbs trail={trails.accounts} />);
    expect(items()).toEqual([["Home", "/"], ["Topics", "/topics"], ["Accounts & Passwords", null]]);
    expect(currentItem()).toBe("Accounts & Passwords");
  });

  it("gives its links a 44px target on phones and touch screens without moving the row", () => {
    render(<TopicsBreadcrumbs trail={trails.accounts} />);
    const nav = screen.getByRole("navigation", { name: "Breadcrumbs" });
    expect(classesOf(nav.querySelector("ol")!)).toEqual(expect.arrayContaining(["touch:-my-3", "flex-wrap"]));
    for (const crumb of nav.querySelectorAll(".breadcrumbs__link")) expect(classesOf(crumb)).toContain("touch:py-3");
  });

  it("puts a subtopic after its topic, which links to the topic's page", async () => {
    const { container } = render(<main><TopicsBreadcrumbs trail={trails.resets} /></main>);
    expect(items()).toEqual([
      ["Home", "/"], ["Topics", "/topics"], ["Accounts & Passwords", "/topics/accounts"], ["Password resets", null],
    ]);
    expect(currentItem()).toBe("Password resets");
    expect(await axeViolations(container)).toEqual([]);
  });
});
