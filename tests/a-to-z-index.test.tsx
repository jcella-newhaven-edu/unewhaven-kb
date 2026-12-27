import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { groupByLetter } from "@/app/articles/a-to-z";
import AToZIndex from "@/app/articles/a-to-z-index";
import { axeViolations } from "./axe";

const guides = [
  { slug: "add-printer", title: "Add a campus printer" },
  { slug: "approve", title: "Approve a sign-in request" },
  { slug: "choose-password", title: "Choose a strong password" },
  { slug: "ecole", title: "École des hautes études login" },
  { slug: "reset", title: "Reset a forgotten password" },
];

const page = (list = guides) => render(<main><h1>All guides</h1><AToZIndex groups={groupByLetter(list)} /></main>);
const letterBar = () => screen.getByRole("navigation", { name: "Letters" });
const classesOf = (el: Element) => el.className.split(/\s+/);
/** A letter's section: its heading, count, Back to letters link and guides. Not a named region. */
const letterSection = (letter: string) =>
  screen.getByRole("heading", { level: 2, name: letter }).parentElement!.parentElement!.parentElement!;

describe("the All guides page", () => {
  it("lists every guide once, by title, under its letter", () => {
    page();
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["A", "C", "E", "R"]);
    const a = letterSection("A");
    expect(within(a).getByText("2 guides")).toBeTruthy();
    expect(within(a).getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Back to letters", "#letters"],
      ["Add a campus printer", "/articles/add-printer"],
      ["Approve a sign-in request", "/articles/approve"],
    ]);
    expect(within(letterSection("E")).getByRole("link", { name: "École des hautes études login" })).toBeTruthy();
  });

  it("doesn't make each letter a landmark, which would fill the landmark list with single letters", () => {
    page();
    expect(screen.queryAllByRole("region")).toEqual([]);
    expect(letterSection("A").tagName).toBe("DIV");
  });

  it("has a letter bar that links the letters with guides and mutes the rest", () => {
    page();
    const bar = letterBar();
    expect(bar.id).toBe("letters");
    expect(within(bar).getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["A", "#letter-a"], ["C", "#letter-c"], ["E", "#letter-e"], ["R", "#letter-r"],
    ]);
    // Every letter from A to Z shows; those with no guides aren't links and screen readers skip them.
    const items = bar.querySelectorAll("li");
    expect([...items].map((item) => item.textContent).join("")).toBe("ABCDEFGHIJKLMNOPQRSTUVWXYZ");
    const b = [...items].find((item) => item.textContent === "B")!;
    expect(b.getAttribute("aria-hidden")).toBe("true");
    expect(b.querySelector("a")).toBeNull();
    // Each letter link goes to its section's heading.
    for (const link of within(bar).getAllByRole("link")) {
      expect(document.getElementById(link.getAttribute("href")!.slice(1))?.tagName).toBe("H2");
    }
  });

  it("adds 0–9 and # only when titles need them, at either end of the bar", () => {
    const { unmount } = page();
    expect(letterBar().textContent).not.toMatch(/0–9|#/);
    unmount();
    page([...guides, { slug: "3d", title: "3D printing" }, { slug: "omega", title: "Ωmega lab" }]);
    const links = within(letterBar()).getAllByRole("link");
    expect(links[0].getAttribute("href")).toBe("#letter-0-9");
    expect(links[0].textContent).toContain("0 to 9");
    expect(links.at(-1)!.getAttribute("href")).toBe("#letter-other");
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.id)).toEqual([
      "letter-0-9", "letter-a", "letter-c", "letter-e", "letter-r", "letter-other",
    ]);
  });

  it("gives the letters, the guide links and Back to letters 44px targets on phones and touch screens", () => {
    page();
    for (const link of within(letterBar()).getAllByRole("link")) {
      expect(classesOf(link)).toEqual(expect.arrayContaining(["max-[49.375rem]:size-11", "pointer-coarse:size-11"]));
    }
    const a = letterSection("A");
    expect(classesOf(within(a).getByRole("link", { name: "Add a campus printer" }))).toContain("pointer-coarse:min-h-11");
    expect(classesOf(within(a).getByRole("link", { name: "Back to letters" }))).toContain("pointer-coarse:min-h-11");
  });

  it("lists guides in up to three columns that read down", () => {
    page();
    const list = within(letterSection("A")).getByRole("list");
    expect(classesOf(list)).toEqual(expect.arrayContaining(["@min-[36rem]/guides:columns-2", "@min-[56rem]/guides:columns-3"]));
  });

  it("says when nothing is published", () => {
    page([]);
    expect(screen.getByText("No guides published yet.")).toBeTruthy();
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("has no axe violations", async () => {
    const { container } = page([...guides, { slug: "3d", title: "3D printing" }, { slug: "omega", title: "Ωmega lab" }]);
    expect(await axeViolations(container)).toEqual([]);
  });
});
