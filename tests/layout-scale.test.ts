import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const css = read("app/globals.css");

describe("the page frame's gutter and header height", () => {
  it("includes the header's 1px bottom border in its height, so sticky toolbars start below it", () => {
    expect(css).toMatch(/--kb-header-height: calc\(4\.625rem \+ 1px\);/);
    expect(css).toMatch(/@media \(width < 48rem\) \{\s*:root \{\s*--kb-gutter: 0\.9375rem;\s*--kb-header-height: calc\(4rem \+ 1px\);/);
    const navbar = read("components/Navbar.tsx");
    expect(navbar).toContain("min-h-(--kb-header-height)");
    expect(navbar).toContain("border-b");
    expect(read("app/layout.tsx")).not.toContain("[--kb-header-height:");
  });

  it("gives the frame and the editor's Save bar the same gutter", () => {
    expect(css).toMatch(/@utility kb-shell \{\s*margin-inline: auto;\s*width: min\(76rem, calc\(100% - 2 \* var\(--kb-gutter\)\)\);/);
    const saveBar = read("app/admin/articles/save-bar.tsx");
    expect(saveBar).toContain("-mx-(--kb-gutter)");
    expect(saveBar).toContain("px-(--kb-gutter)");
    expect(saveBar).not.toMatch(/-mx-8|9375rem/);
  });
});

describe("the stacking order", () => {
  const order = ["raised", "pinned", "toolbar", "savebar", "header", "skip"];

  it("rises from table cells to the skip link", () => {
    const values = order.map((name) => Number(css.match(new RegExp(`--kb-z-${name}: (\\d+);`))?.[1]));
    expect(values.every(Number.isFinite)).toBe(true);
    expect([...values].sort((a, b) => a - b)).toEqual(values);
    expect(new Set(values).size).toBe(values.length);
  });

  it("is what the header, toolbar, Save bar, skip link and tables use", () => {
    expect(read("components/Navbar.tsx")).toContain("z-(--kb-z-header)");
    expect(read("app/admin/admin-styles.ts")).toContain("z-(--kb-z-toolbar)");
    expect(read("app/admin/articles/save-bar.tsx")).toContain("z-(--kb-z-savebar)");
    expect(read("components/SkipLink.tsx")).toContain("focus:z-(--kb-z-skip)");
    expect(read("app/globals.css")).toContain("z-index: var(--kb-z-pinned);");
    expect(read("app/admin/table-view.tsx")).toContain("z-(--kb-z-raised)");
    expect(read("components/ArticleBody.tsx")).toContain("first:z-(--kb-z-raised)");
  });

  it("leaves no written-out z-index in the site's own classes", () => {
    for (const path of ["components/Navbar.tsx", "app/admin/admin-styles.ts", "app/admin/articles/editor.tsx", "app/admin/articles/save-bar.tsx", "app/layout.tsx", "components/SkipLink.tsx", "app/admin/table-view.tsx", "components/ArticleBody.tsx", "app/page.tsx"]) {
      expect(read(path), path).not.toMatch(/(^|[\s:"])z-(\d+|\[\d+\])(?=[\s"`])/);
    }
  });
});

describe("text sizes", () => {
  it("uses only sizes the theme defines, so none silently falls back to the inherited size", () => {
    for (const path of ["app/page.tsx", "app/browse-styles.ts", "app/admin/admin-styles.ts", "components/ArticlePresentation.tsx", "components/Navbar.tsx"]) {
      expect(read(path), path).not.toMatch(/\btext-(caption|lead|label)\b/);
    }
  });
});
