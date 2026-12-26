import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import AllGuides from "@/app/articles/all-guides";
import { groupGuides } from "@/app/articles/guide-groups";
import { axeViolations } from "./axe";

const tree = [
  {
    slug: "accounts",
    title: "Accounts & Passwords",
    icon: "key",
    description: "Sign in, reset your password and set up multi-factor authentication.",
    subtopics: [
      { slug: "mfa", title: "Multi-factor authentication", icon: "shield-check" },
      { slug: "resets", title: "Password resets", icon: "key" },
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

const page = (selectedSlug?: string) =>
  render(<main><h1>All guides</h1><AllGuides groups={groups} selectedSlug={selectedSlug} /></main>);
const sidebar = () => screen.getByRole("navigation", { name: "Topics" });
const picker = () => screen.getByRole("navigation", { name: "Choose a topic" });
const hrefs = (links: HTMLElement[]) => links.map((link) => link.getAttribute("href"));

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

  it("narrows to one topic, grouped by subtopic, with a way back", () => {
    page("accounts");
    expect(screen.getByRole("heading", { level: 2, name: "Accounts & Passwords" })).toBeTruthy();
    expect(screen.getByText("Sign in, reset your password and set up multi-factor authentication.")).toBeTruthy();
    expect(screen.getByText("4 guides · 2 subtopics")).toBeTruthy();
    expect(screen.getByRole("link", { name: "All guides" }).getAttribute("href")).toBe("/articles");
    expect(screen.queryByRole("heading", { name: "Printing" })).toBeNull();
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "Multi-factor authentication22 guides",
      "Password resets11 guide",
    ]);
    const current = within(sidebar()).getByRole("link", { current: "page" });
    expect(current.getAttribute("href")).toBe("/articles?topic=accounts");
    // The chosen topic's subtopics open in the sidebar.
    expect(within(sidebar()).getByRole("list", { name: "Accounts & Passwords subtopics" })).toBeTruthy();
    expect(screen.getByText("Showing").closest("summary")?.textContent).toContain("Accounts & Passwords (4)");
  });

  it("narrows to one subtopic, with links back to its topic and All guides", () => {
    page("mfa");
    expect(screen.getByRole("heading", { level: 2, name: "Multi-factor authentication" })).toBeTruthy();
    expect(screen.getByText("2 guides in Accounts & Passwords")).toBeTruthy();
    const region = screen.getByRole("region", { name: "Multi-factor authentication" });
    expect(hrefs(within(region).getAllByRole("link"))).toEqual([
      "/articles", "/articles?topic=accounts", "/articles/approve", "/articles/print-code",
    ]);
    expect(within(sidebar()).getByRole("link", { current: "page" }).getAttribute("href")).toBe("/articles?topic=mfa");
    expect(within(picker()).getByRole("link", { current: "page" }).getAttribute("href")).toBe("/articles?topic=mfa");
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

  it.each([undefined, "accounts", "mfa", "nope"])("has no axe violations (topic %s)", async (slug) => {
    const { container } = page(slug);
    expect(await axeViolations(container)).toEqual([]);
  });
});
