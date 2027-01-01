import type { JSONContent } from "@tiptap/core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DraftPreviewContent } from "@/app/admin/articles/draft-preview";

const text = (value: string, marks?: JSONContent["marks"]): JSONContent => ({ type: "text", text: value, marks });
const heading = (title: string): JSONContent => ({ type: "heading", attrs: { level: 2 }, content: [text(title)] });
const paragraph = (...content: JSONContent[]): JSONContent => ({ type: "paragraph", content });
const link = (value: string, href: string) => text(value, [{ type: "link", attrs: { href } }]);

// A link to a heading as the published page names it, from its On this page outline.
const body: JSONContent = {
  type: "doc",
  content: [
    paragraph(link("Skip to the steps", "#section-steps"), text(" or "), link("see the top", "#kb-content")),
    heading("Before you start"),
    paragraph(text("Charge the laptop.")),
    heading("Steps"),
    paragraph(text("Open the app.")),
  ],
};

let scrolled: Element[];

beforeEach(() => {
  scrolled = [];
  window.history.replaceState(null, "", "/admin/articles/vpn/edit");
  // jsdom has no layout, so scrolling is recorded instead.
  Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
    scrolled.push(this);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the draft preview's links to a heading", () => {
  it("go to that heading in the preview, and leave the editor's address alone", async () => {
    const user = userEvent.setup();
    render(
      <>
        <section aria-label="Live article"><DraftPreviewContent title="Connect to the VPN" summary="" body={body} /></section>
        <section aria-label="Draft"><DraftPreviewContent title="Connect to the VPN" summary="" body={body} /></section>
      </>,
    );
    const draft = within(screen.getByRole("region", { name: "Draft" }));
    await user.click(draft.getByRole("link", { name: "Skip to the steps" }));

    // The Steps heading of this preview, not the other one.
    const steps = draft.getByRole("heading", { name: "Steps", level: 2 });
    expect(scrolled).toEqual([steps]);
    expect(window.location.pathname + window.location.hash).toBe("/admin/articles/vpn/edit");

    // The two previews' heading IDs are unique on the page.
    const ids = [...document.querySelectorAll("h2[id]")].map((element) => element.id);
    expect(new Set(ids).size).toBe(4);
    expect(steps.id).toMatch(/^preview-.+-steps$/);
  });

  it("go nowhere for a link to a part of the page the preview doesn't have, without changing the address", async () => {
    const user = userEvent.setup();
    render(<DraftPreviewContent title="Connect to the VPN" summary="" body={body} />);
    await user.click(screen.getByRole("link", { name: "see the top" }));
    expect(scrolled).toEqual([]);
    expect(window.location.hash).toBe("");
  });

  it("are also followed from the keyboard", async () => {
    const user = userEvent.setup();
    render(<DraftPreviewContent title="Connect to the VPN" summary="" body={body} />);
    screen.getByRole("link", { name: "Skip to the steps" }).focus();
    await user.keyboard("{Enter}");
    expect(scrolled).toEqual([screen.getByRole("heading", { name: "Steps", level: 2 })]);
    expect(window.location.hash).toBe("");
  });
});
