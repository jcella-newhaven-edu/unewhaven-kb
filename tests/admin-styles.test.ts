import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { adminStyles, adminTable } from "@/app/admin/admin-styles";

const classes = (value: string) => value.split(/\s+/);

describe("admin form and table styles", () => {
  it("bolds plain span labels and HeroUI labels, but not HeroUI hints and errors, which carry data-slot", () => {
    const field = classes(adminStyles.field);
    expect(field).toContain("[&>span:not([data-slot])]:font-semibold");
    // A Select's HeroUI Label is a <span data-slot="label">; tests/admin-field-labels.test.tsx renders one.
    expect(field).toContain("[&>[data-slot=label]]:font-semibold");
    expect(field).not.toContain("[&>span]:font-semibold");
    expect(field).toContain("[&>[data-slot=description]]:text-kb-muted");
  });

  it("keeps a field's label and control at the top when the field beside it is taller", () => {
    expect(classes(adminStyles.field)).toContain("content-start");
  });

  it("aligns every table cell to the top, so short cells line up with the first line of tall ones", () => {
    for (const cell of [adminTable.name, adminTable.cell, adminTable.plainCell, adminTable.actions]) expect(classes(cell)).toContain("align-top");
  });

  it("gives the actions cell the full width of a phone card, without a label", () => {
    const actions = classes(adminTable.actions);
    expect(actions).toContain("max-[52rem]:col-span-full");
    expect(actions.some((name) => name.includes("content-[attr(data-label)]"))).toBe(false);
    expect(classes(adminTable.phoneHidden)).toEqual(["max-[52rem]:hidden"]);
  });

  it("shows a cell whose content names itself, like the status chips, without a label on phone cards", () => {
    const plain = classes(adminTable.plainCell);
    expect(plain.some((name) => name.includes("content-[attr(data-label)]"))).toBe(false);
    // Otherwise it looks like any other cell.
    expect(plain).toEqual(classes(adminTable.cell).filter((name) => !name.includes("before:")));
  });

  it("puts every table's row buttons in the shared actions row", () => {
    // Each admin table's actions cell, such as the Dashboard's, Topics', Service alerts' and Trash's,
    // and the links in Search insights' rows.
    const files = readdirSync(new URL("../app/admin/", import.meta.url), { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".tsx"))
      .map((file) => [file, readFileSync(new URL(`../app/admin/${file}`, import.meta.url), "utf8")] as const)
      .filter(([, source]) => source.includes("className={adminTable.actions}"));
    expect(files.map(([file]) => file).sort()).toEqual([
      "alerts/page.tsx", "getting-started/group-list.tsx", "page.tsx", "search-insights/page.tsx", "search-synonyms/page.tsx",
      "topics/page.tsx", "trash/trash-view.tsx",
    ]);
    for (const [file, source] of files) {
      const cells = [...source.matchAll(/className=\{adminTable\.actions\}>\s*\n\s*(<[^\n]*)/g)];
      expect(cells.length, file).toBeGreaterThan(0);
      for (const [, next] of cells) {
        // The Articles dashboard's row actions are a component, which renders the same row.
        if (next === "<ArticleRowActions") continue;
        expect(next, file).toBe("<div className={adminTable.actionList}>");
      }
    }
    const rowActions = readFileSync(new URL("../app/admin/article-row-actions.tsx", import.meta.url), "utf8");
    expect(rowActions).toContain("<div className={adminTable.actionList}>");
  });

  it("marks the current tab like HeroUI's selected tab, without an outline, on the Articles status tabs", () => {
    const tab = classes(adminStyles.tab);
    expect(tab).toEqual(expect.arrayContaining(["aria-[current=page]:bg-segment", "aria-[current=page]:shadow-surface", "aria-[current=page]:text-kb-heading"]));
    expect(tab.some((name) => /(^|:)border(-|$)/.test(name))).toBe(false);
    // The tabs use the shared style and the label that turns bold on the current tab.
    const source = readFileSync(new URL("../app/admin/page.tsx", import.meta.url), "utf8");
    expect(source).toContain("${adminStyles.tab} ");
    expect(source).toMatch(/<TabLabel current=\{[^}]+\}>\{label\}<\/TabLabel>/);
  });
});

describe("colours HeroUI gets wrong for this site", () => {
  const css = readFileSync("app/globals.css", "utf8");
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (high + 0.05) / (low + 0.05);
  };

  it("gives solid danger buttons a red their white label reads on at 4.5:1, at rest, hovered and pressed", () => {
    const rule = /\.button--danger \{([^}]*)\}/.exec(css)?.[1] ?? "";
    for (const name of ["--button-bg", "--button-bg-hover", "--button-bg-pressed"]) {
      const value = new RegExp(`${name}: (#[0-9a-f]{6});`).exec(rule)?.[1];
      expect(value, name).toBeDefined();
      // HeroUI's --danger-foreground, "snow".
      expect(contrast(value!, "#fcfcfc")).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("darkens soft success text in light mode only, where HeroUI's is 4.04:1 on its tint", () => {
    const light = /:root \{[^}]*--success-soft-foreground: (#[0-9a-f]{6});/.exec(css)?.[1];
    expect(light).toBeDefined();
    expect(contrast(light!, "#ffffff")).toBeGreaterThanOrEqual(5.5);
    // The light value is unlayered, so dark mode restates HeroUI's own.
    expect(css).toMatch(/\.dark \{[^}]*--success-soft-foreground: color-mix\(in oklab, var\(--success\) 80%, var\(--foreground\) 30%\);/);
  });
});
