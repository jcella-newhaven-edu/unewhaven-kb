import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import BoldSafeLabel from "@/components/BoldSafeLabel";
import { axeViolations } from "./axe";

function parts(label: Element) {
  const [shown, spacer] = Array.from(label.children) as HTMLElement[];
  return { shown, spacer };
}

describe("BoldSafeLabel", () => {
  it("is bold only where asked, keeps its bold width and is read once", async () => {
    const { container } = render(
      <nav aria-label="Publication status">
        <a href="/admin?status=all" aria-current="true"><BoldSafeLabel bold>All articles</BoldSafeLabel> <span>12</span></a>
        <a href="/admin?status=draft"><BoldSafeLabel bold={false}>Drafts</BoldSafeLabel> <span>1</span></a>
      </nav>,
    );

    // The hidden bold copy that reserves the width isn't part of the link's name.
    const current = screen.getByRole("link", { name: "All articles 12" });
    const other = screen.getByRole("link", { name: "Drafts 1" });
    expect(screen.getAllByText("Drafts")).toHaveLength(2);

    for (const [link, bold] of [[current, true], [other, false]] as const) {
      const label = link.firstElementChild as HTMLElement;
      const { shown, spacer } = parts(label);
      expect(shown.classList.contains("font-bold")).toBe(bold);
      // Both sit in the same grid cell, so the label is as wide as its bold copy whichever link is
      // current, and no taller.
      for (const part of [shown, spacer]) expect(part.className.split(" ")).toEqual(expect.arrayContaining(["col-start-1", "row-start-1"]));
      expect(label.className.split(" ")).toContain("inline-grid");
      expect(spacer.getAttribute("aria-hidden")).toBe("true");
      expect(spacer.className.split(" ")).toEqual(expect.arrayContaining(["invisible", "font-bold"]));
    }
    expect(await axeViolations(container)).toEqual([]);
  });

});
