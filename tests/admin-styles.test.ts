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

  it("makes the link panel's buttons 44px tall on phones and touch screens", () => {
    expect(classes(adminStyles.linkControls)).toContain("touch:[&>button]:min-h-11");
  });

  it("keeps a field's label and control at the top when the field beside it is taller", () => {
    expect(classes(adminStyles.field)).toContain("content-start");
  });

  it("aligns every table cell to the top, so short cells line up with the first line of tall ones", () => {
    for (const cell of [adminTable.name, adminTable.cell, adminTable.plainCell, adminTable.actions]) expect(classes(cell)).toContain("align-top");
  });

  it("gives the actions cell the full width of a phone card, without a label", () => {
    const actions = classes(adminTable.actions);
    expect(actions).toContain("max-table:col-span-full");
    expect(actions.some((name) => name.includes("content-[attr(data-label)]"))).toBe(false);
    expect(classes(adminTable.phoneHidden)).toEqual(["max-table:hidden"]);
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
    // aria-current="true": the admin menu's Articles link is the current page; the tabs filter it.
    expect(tab).toEqual(expect.arrayContaining(["aria-[current=true]:bg-segment", "aria-[current=true]:shadow-surface", "aria-[current=true]:text-kb-heading"]));
    expect(tab.some((name) => name.includes("current=page"))).toBe(false);
    expect(tab.some((name) => /(^|:)border(-|$)/.test(name))).toBe(false);
    // The tabs use the shared style and the label that turns bold on the current tab.
    const source = readFileSync(new URL("../app/admin/status-tabs.tsx", import.meta.url), "utf8");
    expect(source).toContain("${adminStyles.tab} ");
    expect(source).toMatch(/<BoldSafeLabel bold=\{current\}>\{label\}<\/BoldSafeLabel>/);
  });

  it("gives every admin dialog's title one style, as heavy as the card headings, never HeroUI's lighter default", () => {
    expect(classes(adminStyles.dialogHeading)).toEqual(expect.arrayContaining(["text-lg", "font-bold", "text-kb-heading"]));
    const headings = readdirSync(new URL("../app/admin/", import.meta.url), { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".tsx"))
      .flatMap((file) => {
        const source = readFileSync(new URL(`../app/admin/${file}`, import.meta.url), "utf8");
        return [...source.matchAll(/<(?:Modal|AlertDialog)\.Heading\b[^>]*>/g)].map(([tag]) => [file, tag] as const);
      });
    // The editor's dialogs, the unsaved-changes warning, the version notes and every delete dialog.
    expect(headings.length).toBeGreaterThanOrEqual(15);
    for (const [file, tag] of headings) expect(tag, file).toMatch(/className=\{(?:adminStyles|styles)\.dialogHeading\}/);
  });

  it("gives standalone admin links and controls a 44px target on phones and touch screens", () => {
    for (const style of [adminStyles.textAction, adminStyles.tab, adminStyles.filterTrigger, adminStyles.filterItem]) {
      expect(classes(style)).toContain("touch:min-h-11");
    }
    // New article and Sign in are HeroUI's primary pill button, 44px tall there.
    expect(classes(adminStyles.primaryLink)).toEqual(expect.arrayContaining(["button", "button--primary", "touch:h-11"]));
    expect(classes(adminStyles.rowAction)).toContain("touch:h-11");
    expect(classes(adminStyles.rowActionIcon)).toContain("touch:w-11");
    // A link inside a sentence keeps its line's height.
    expect(adminStyles.backLink).not.toContain("min-h");
    // A page's address under its label (a topic's or a group's URL) stands on its own, with the
    // site's focus outline instead of a hand-written one.
    expect(classes(adminStyles.slug)).toEqual(expect.arrayContaining(["touch:[&_a]:min-h-11", "touch:[&_a]:inline-flex", "[&_a]:kb-focus"]));
    expect(adminStyles.slug).not.toContain("outline-2");
  });

  it("uses the standalone link style, not the in-sentence one, for the editor's live address and Activity link", () => {
    const card = readFileSync(new URL("../app/admin/articles/publication-card.tsx", import.meta.url), "utf8");
    expect(card).toContain("className={`${styles.textAction} wrap-anywhere`}>/articles/{live.slug}");
    const page = readFileSync(new URL("../app/admin/articles/[slug]/page.tsx", import.meta.url), "utf8");
    expect(page).toMatch(/className=\{styles\.textAction\}\s+prefetch=\{false\}\s*>\s*Activity for this article/);
  });

  it("lifts a row's title link over the details under it, so its whole 44px target takes taps", () => {
    expect(classes(adminStyles.rowLink)).toEqual(expect.arrayContaining(["relative", "touch:py-3", "touch:-my-3"]));
  });

  it("fits all five status tabs beside the expanded admin menu at 1024px: 10px each side", () => {
    expect(classes(adminStyles.tab)).toContain("px-2.5");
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

  const root = /:root \{([^}]*)\}/.exec(css)?.[1] ?? "";
  const rootHex = (name: string): string => {
    const value = new RegExp(`${name}: ([^;]+);`).exec(root)?.[1];
    expect(value, name).toBeDefined();
    const reference = /^var\((--[\w-]+)\)$/.exec(value!);
    return reference ? rootHex(reference[1]) : value!;
  };

  it("gives solid danger buttons a red their white label reads on at 4.5:1, at rest, hovered and pressed", () => {
    const rule = /\.button--danger \{([^}]*)\}/.exec(css)?.[1] ?? "";
    for (const name of ["--button-bg", "--button-bg-hover", "--button-bg-pressed"]) {
      const reference = new RegExp(`${name}: var\\((--[\\w-]+)\\);`).exec(rule)?.[1];
      expect(reference, name).toBeDefined();
      // HeroUI's --danger-foreground, "snow". The solid reds are the same in both themes.
      expect(contrast(rootHex(reference!), "#fcfcfc")).toBeGreaterThanOrEqual(4.5);
      expect(/\.dark \{[^}]*--kb-danger-solid/.test(css)).toBe(false);
    }
  });

  it("darkens soft success, danger and warning text in light mode only, where HeroUI's are 4.04, 4.24 and 4.15:1 on their tints", () => {
    for (const name of ["--success-soft-foreground", "--danger-soft-foreground", "--warning-soft-foreground"]) {
      // On white; the tints are lighter than --kb-hover, where these are at least 5:1 (control-contrast).
      expect(contrast(rootHex(name), "#ffffff"), name).toBeGreaterThanOrEqual(5.5);
      // The light values are unlayered, so dark mode restates HeroUI's own.
      const hue = name.split("-")[2];
      expect(css).toMatch(new RegExp(`\\.dark \\{[^}]*${name}: color-mix\\(in oklab, var\\(--${hue}\\) 80%, var\\(--foreground\\) 30%\\);`));
    }
  });
});

describe("styles shared instead of copied", () => {
  const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? sources(`${dir}/${entry.name}`) : /\.tsx?$/.test(entry.name) ? [`${dir}/${entry.name}`] : []);
  const adminFiles = sources("app/admin").filter((file) => !file.endsWith("admin-styles.ts"));

  it("keeps the card, hint, legend and page title in adminStyles, not copied into pages", () => {
    for (const file of adminFiles) {
      const source = readFileSync(file, "utf8");
      expect(source, file).not.toContain("rounded-card border border-kb-line bg-kb-panel");
      expect(source, file).not.toContain('"text-sm leading-normal text-kb-muted"');
      expect(source, file).not.toContain('"pb-1.5 text-sm font-bold text-kb-heading"');
      expect(source, file).not.toContain("browseStyles.headingText");
      // Page notices are HeroUI alerts (AdminFeedback), not a hand-styled paragraph.
      expect(source, file).not.toContain("adminStyles.notice");
    }
    expect(adminStyles).not.toHaveProperty("notice");
  });
});

