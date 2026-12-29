import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import SkipLink, { ADMIN_PAGE_ID } from "@/components/SkipLink";

describe("Skip to content", () => {
  it("goes to the page content, and without scripts too", () => {
    render(<><SkipLink /><div id="kb-content" tabIndex={-1}>Content</div></>);
    const link = screen.getByRole("link", { name: "Skip to content" });
    expect(link.getAttribute("href")).toBe("#kb-content");
    // No admin page column: the link is followed as usual.
    expect(fireEvent.click(link)).toBe(true);
  });

  it("goes past the admin menu to the page column on an admin page", () => {
    Element.prototype.scrollIntoView ??= () => {};
    render(
      <>
        <SkipLink />
        <div id="kb-content" tabIndex={-1}>
          <nav aria-label="Administration"><a href="/admin">Articles</a></nav>
          <div id={ADMIN_PAGE_ID} tabIndex={-1}>Page</div>
        </div>
      </>,
    );
    const followed = fireEvent.click(screen.getByRole("link", { name: "Skip to content" }));
    expect(followed).toBe(false);
    expect(document.activeElement?.id).toBe(ADMIN_PAGE_ID);
  });
});
