import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { breakpoints, minWidthQuery } from "@/lib/breakpoints";

// The scripts' widths (lib/breakpoints.ts) must match the classes' (app/globals.css), or a layout
// switched by a script and one switched by a class would part at some width.
const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
const themed = new Map([...css.matchAll(/--breakpoint-([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));

describe("breakpoints", () => {
  it("name the site's own layout widths once, in globals.css", () => {
    expect(Object.fromEntries(themed)).toEqual({
      xs: "23rem",
      phone: "33.125rem",
      tablet: "49.375rem",
      table: "52rem",
      cards: "56rem",
      wide: "66.875rem",
    });
  });

  it("give scripts the same widths as the classes", () => {
    // sm and lg are Tailwind's own, which globals.css doesn't restate. Below sm is also where the
    // touch: variant applies at any pointer.
    expect(breakpoints.sm).toBe("40rem");
    expect(css).toMatch(/@custom-variant touch \{\s*@media \(width < 40rem\)/);
    expect(minWidthQuery("sm")).toBe("(width >= 40rem)");
    expect(breakpoints.lg).toBe("64rem");
    expect(breakpoints.table).toBe(themed.get("table"));
    expect(minWidthQuery("table")).toBe("(width >= 52rem)");
    expect(minWidthQuery("lg")).toBe("(width >= 64rem)");
  });

  it("are never written out in class names", () => {
    const sources = ["app/admin/admin-menu.tsx", "app/admin/articles/editor-nodes.tsx", "app/admin/table-view-state.ts", "app/articles/[slug]/page.tsx", "components/TopicSidebar.tsx"];
    for (const file of sources) {
      const text = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
      expect(text, file).not.toMatch(/(min|max)-\[[\d.]+(rem|px)\]:|min-width:\s*\d/);
    }
  });
});
