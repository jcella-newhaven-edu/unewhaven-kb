import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  applyPreset,
  defaultView,
  hasChosenWidths,
  isDefaultView,
  matchingPreset,
  parseTableView,
  resetView,
  resetWidths,
  resizeByKey,
  serializeTableView,
  setColumnWidth,
  tableViewCss,
  tableViewVars,
  toggleColumn,
  type TableViewConfig,
} from "@/app/admin/table-view-state";
import { articlesView, trashView } from "@/app/admin/table-views";

const config = articlesView as TableViewConfig;
const all = config.columns.map(({ id }) => id);
const column = (id: string) => config.columns.find((candidate) => candidate.id === id)!;

describe("the column view cookie", () => {
  it("reads nothing, another version or junk as the default view", () => {
    for (const raw of [undefined, null, "", "v2.h-status", "v1.x-status", "v1.h-status.w-status:120.extra", "not a view", `v1.h-${"a".repeat(500)}`]) {
      expect(parseTableView(config, raw)).toEqual({ hidden: [], widths: {} });
    }
  });

  it("reads hidden columns and widths", () => {
    expect(parseTableView(config, "v1.h-author-views.w-status:160-updated:140")).toEqual({
      hidden: ["author", "views"],
      widths: { status: 160, updated: 140 },
    });
  });

  it("ignores unknown columns, columns that can't be hidden or resized, and bad widths", () => {
    expect(parseTableView(config, "v1.h-title-actions-ghost-views-Status.w-title:400-actions:300-ghost:200-views:x-status:-5-author:150")).toEqual({
      hidden: ["views"],
      widths: { author: 150 },
    });
  });

  it("keeps widths within each column's limits", () => {
    expect(parseTableView(config, "v1.w-status:5-views:9999")).toEqual({
      hidden: [],
      widths: { status: column("status").min, views: column("views").max },
    });
  });

  it("puts hidden columns in table order, so the same view always gives the same value", () => {
    expect(parseTableView(config, "v1.h-views-author").hidden).toEqual(["author", "views"]);
  });

  it("writes only what differs from the default, and nothing for the default view", () => {
    expect(serializeTableView(config, defaultView(config))).toBe("");
    expect(serializeTableView(config, { hidden: ["views", "author"], widths: {} })).toBe("v1.h-author-views");
    expect(serializeTableView(config, { hidden: [], widths: { status: 160 } })).toBe("v1.w-status:160");
    expect(serializeTableView(config, { hidden: ["reviewed"], widths: { status: 160.4, views: 120 } })).toBe("v1.h-reviewed.w-status:160-views:120");
  });

  it("uses only characters a cookie value allows, and reads back what it wrote", () => {
    const view = { hidden: ["author", "published"], widths: { status: 200, reviewed: 180, views: 96 } };
    const raw = serializeTableView(config, view);
    expect(raw).toMatch(/^[a-z0-9.:\-]+$/);
    expect(raw.length).toBeLessThan(120);
    expect(parseTableView(config, raw)).toEqual(view);
  });

  it("can record that every column shows when the default view hides some", () => {
    const hiding: TableViewConfig = { ...config, presets: [{ id: "default", label: "Default", description: "", hidden: ["views"] }] };
    expect(defaultView(hiding).hidden).toEqual(["views"]);
    expect(serializeTableView(hiding, { hidden: [], widths: {} })).toBe("v1.h");
    expect(parseTableView(hiding, "v1.h").hidden).toEqual([]);
    expect(parseTableView(hiding, "").hidden).toEqual(["views"]);
  });
});

describe("choosing columns", () => {
  it("hides and shows a column", () => {
    const hidden = toggleColumn(config, defaultView(config), "views");
    expect(hidden.hidden).toEqual(["views"]);
    expect(toggleColumn(config, hidden, "views").hidden).toEqual([]);
  });

  it("never hides the Article or Actions column", () => {
    expect(toggleColumn(config, defaultView(config), "title").hidden).toEqual([]);
    expect(toggleColumn(config, defaultView(config), "actions").hidden).toEqual([]);
  });

  it("switches to a preset's columns and keeps the widths", () => {
    const view = { hidden: ["status"], widths: { status: 200 } };
    expect(applyPreset(config, view, "upkeep")).toEqual({ hidden: ["author", "published", "updated"], widths: { status: 200 } });
    expect(applyPreset(config, view, "publishing")).toEqual({ hidden: ["reviewed", "views"], widths: { status: 200 } });
    expect(applyPreset(config, view, "default").hidden).toEqual([]);
    expect(applyPreset(config, view, "missing")).toBe(view);
  });

  it("leaves columns this person can't see as they were when they choose a preset or reset", () => {
    const editor = all.filter((id) => id !== "author");
    // An editor choosing Upkeep doesn't hide Author for an administrator on the same browser.
    const upkeep = applyPreset(config, defaultView(config), "upkeep", editor);
    expect(upkeep.hidden).toEqual(["published", "updated"]);
    expect(matchingPreset(config, upkeep, editor)?.id).toBe("upkeep");
    // Showing the dates again is the default view, with nothing to reset and no cookie.
    const back = toggleColumn(config, toggleColumn(config, upkeep, "published"), "updated");
    expect(matchingPreset(config, back, editor)?.id).toBe("default");
    expect(isDefaultView(config, back, editor)).toBe(true);
    expect(serializeTableView(config, back)).toBe("");
    // Nor does it show an Author column an administrator hid.
    expect(applyPreset(config, { hidden: ["author"], widths: {} }, "publishing", editor).hidden).toEqual(["author", "reviewed", "views"]);
    expect(resetView(config, { hidden: ["author", "views"], widths: { status: 200 } }, editor)).toEqual({ hidden: ["author"], widths: {} });
    expect(isDefaultView(config, { hidden: ["author"], widths: {} }, editor)).toBe(true);
    expect(isDefaultView(config, { hidden: ["author"], widths: {} }, all)).toBe(false);
    expect(isDefaultView(config, { hidden: [], widths: { status: 200 } }, all)).toBe(false);
    expect(resetView(config, { hidden: ["author", "views"], widths: { status: 200 } }, all)).toEqual({ hidden: [], widths: {} });
  });

  it("keeps a width chosen for a column this person can't see, and doesn't count it as a change", () => {
    const editor = all.filter((id) => id !== "author");
    // An administrator widened Author on this browser; to an editor the view is the default one.
    const adminWidth = { hidden: [], widths: { author: 200 } };
    expect(hasChosenWidths(adminWidth, editor)).toBe(false);
    expect(isDefaultView(config, adminWidth, editor)).toBe(true);
    expect(resetWidths(config, adminWidth, editor)).toEqual(adminWidth);
    expect(resetView(config, adminWidth, editor)).toEqual(adminWidth);
    // The editor's own widths still reset, and the administrator's stays.
    const both = { hidden: ["views"], widths: { status: 210, author: 200 } };
    expect(hasChosenWidths(both, editor)).toBe(true);
    expect(isDefaultView(config, both, editor)).toBe(false);
    expect(resetWidths(config, both, editor)).toEqual({ hidden: ["views"], widths: { author: 200 } });
    expect(resetView(config, both, editor)).toEqual({ hidden: [], widths: { author: 200 } });
    // To the administrator, who sees Author, it's a chosen width.
    expect(hasChosenWidths(adminWidth, all)).toBe(true);
    expect(isDefaultView(config, adminWidth, all)).toBe(false);
    expect(resetWidths(config, both, all)).toEqual({ hidden: ["views"], widths: {} });
  });

  it("says which preset is showing, among the columns this person can see", () => {
    expect(matchingPreset(config, defaultView(config), all)?.id).toBe("default");
    expect(matchingPreset(config, { hidden: ["reviewed", "views"], widths: {} }, all)?.id).toBe("publishing");
    expect(matchingPreset(config, { hidden: ["views"], widths: {} }, all)).toBeUndefined();
    // Editors have no Author column, so Upkeep without hiding Author still matches for them.
    const editor = all.filter((id) => id !== "author");
    expect(matchingPreset(config, { hidden: ["published", "updated"], widths: {} }, editor)?.id).toBe("upkeep");
  });
});

describe("column widths", () => {
  it("sets, limits and resets a width", () => {
    const view = setColumnWidth(config, defaultView(config), "status", 210);
    expect(view.widths).toEqual({ status: 210 });
    expect(setColumnWidth(config, view, "status", 1).widths).toEqual({ status: column("status").min });
    expect(setColumnWidth(config, view, "status", null).widths).toEqual({});
    expect(setColumnWidth(config, view, "title", 500).widths).toEqual({ status: 210 });
    expect(resetWidths(config, { hidden: ["views"], widths: { status: 210, author: 150 } })).toEqual({ hidden: ["views"], widths: {} });
  });

  it("moves a column's start edge from the keyboard: Left widens, Right narrows", () => {
    const status = column("status");
    expect(resizeByKey(status, 150, "ArrowLeft")).toBe(166);
    expect(resizeByKey(status, 150, "ArrowRight")).toBe(134);
    expect(resizeByKey(status, status.min! + 4, "ArrowRight")).toBe(status.min);
    expect(resizeByKey(status, status.max! - 4, "ArrowLeft")).toBe(status.max);
    expect(resizeByKey(status, 150, "Home")).toBe(status.min);
    expect(resizeByKey(status, 150, "End")).toBe(status.max);
    expect(resizeByKey(status, 150, "Enter")).toBeNull();
    expect(resizeByKey(status, 150, "ArrowUp")).toBeUndefined();
    expect(resizeByKey(status, 150, " ")).toBeUndefined();
  });

  it("swaps Left and Right in right-to-left text, where the handle is on the right edge", () => {
    expect(resizeByKey(column("status"), 150, "ArrowRight", true)).toBe(166);
    expect(resizeByKey(column("status"), 150, "ArrowLeft", true)).toBe(134);
  });

  it("doesn't resize the Article or Actions column", () => {
    expect(resizeByKey(column("title"), 300, "ArrowRight")).toBeUndefined();
    expect(resizeByKey(column("actions"), 150, "ArrowRight")).toBeUndefined();
  });

  it("has minimums of at least 6rem and defaults inside the limits", () => {
    for (const view of [articlesView, trashView] as TableViewConfig[]) {
      for (const { min, max, width, fill } of view.columns) {
        if (fill || min === undefined) continue;
        expect(min).toBeGreaterThanOrEqual(96);
        expect(width).toBeGreaterThanOrEqual(min);
        expect(width).toBeLessThanOrEqual(max!);
      }
    }
  });

  it("fits the default Articles table beside the admin menu in a 1440px window", () => {
    // 1440px: the frame is min(88rem, 100% - 4rem) = 1376px, less the 14rem menu, the 2.5rem gap
    // and the list card's 1px edges.
    const content = 1376 - 224 - 40 - 2;
    const total = config.columns.reduce((sum, { width }) => sum + width, 0);
    expect(total).toBeLessThanOrEqual(content);
  });

  it("gives Views room for its 7-day trend on one line without squeezing Article by more than a step", () => {
    // "7 days: 1,234" is about 85px in the cell's 14px text, inside the cell's 16px padding each side.
    expect(column("views").width - 32).toBeGreaterThanOrEqual(85);
    // Views took its extra 16px from Article's minimum, so the defaults still fit at 1440.
    expect(column("title").width).toBeGreaterThanOrEqual(220 - 16);
  });

  it("still reads views saved before the default widths changed", () => {
    // Views' default used to be 104 and Article's minimum 220: a saved width is kept as it was.
    expect(parseTableView(config, "v1.h-author.w-views:104")).toEqual({ hidden: ["author"], widths: { views: 104 } });
    expect(parseTableView(config, "v1.w-status:200-views:96")).toEqual({ hidden: [], widths: { status: 200, views: 96 } });
  });
});

describe("the view's CSS", () => {
  it("hides hidden columns, sizes the rest in rem and sets the table's minimum width, from 52rem only", () => {
    const css = tableViewCss(config, { hidden: ["views"], widths: { status: 200 } }, all);
    expect(css.startsWith("@media (width >= 52rem){")).toBe(true);
    expect(css).toContain('[data-table-view="articles"] [data-col="views"]{display:none}');
    // Pixels at the default text size, as rem, so the columns grow with the browser's text size.
    expect(css).toContain('[data-table-view="articles"] th[data-col="status"]{width:12.5rem}');
    expect(css).toContain('[data-table-view="articles"] th[data-col="author"]{width:6rem}');
    expect(css).not.toMatch(/\dpx/);
    // The Article column takes the space that's left.
    expect(css).toContain('[data-table-view="articles"] th[data-col="title"]{width:auto}');
    const expected = config.columns.filter(({ id }) => id !== "views").reduce((sum, item) => sum + (item.id === "status" ? 200 : item.width), 0);
    expect(css).toContain(`[data-table-view="articles"] table{min-width:${expected / 16}rem}`);
  });

  it("tells the scrolling area the pinned Actions column's width, and leaves its stickiness to globals.css", () => {
    expect(tableViewVars(config, { hidden: [], widths: {} })).toEqual({ "--kb-pinned-end": "9rem" });
    expect(tableViewVars(trashView as TableViewConfig, { hidden: [], widths: {} })).toEqual({ "--kb-pinned-end": "18rem" });
    expect(tableViewCss(config, { hidden: [], widths: {} }, all)).not.toContain("sticky");
    const globals = readFileSync("app/globals.css", "utf8");
    expect(globals).toMatch(/\[data-table-view\] \[data-pinned\] \{\s*@variant table \{\s*position: sticky;\s*inset-inline-end: 0;\s*z-index: var\(--kb-z-pinned\);/);
    expect(globals).toMatch(/\[data-table-view\] td\[data-pinned\] \{\s*@variant table \{\s*background-color: var\(--background\);/);
  });

  it("marks the pinned column's cells on each table with a view", () => {
    for (const file of ["app/admin/page.tsx", "app/admin/trash/trash-view.tsx"]) {
      const source = readFileSync(file, "utf8");
      expect(source, file).toMatch(/<th scope="col" data-col="actions" data-pinned=""/);
      expect(source, file).toMatch(/<td data-col="actions" data-pinned=""/);
    }
  });

  it("leaves out columns this person doesn't have", () => {
    const css = tableViewCss(config, { hidden: ["author"], widths: {} }, all.filter((id) => id !== "author"));
    expect(css).not.toContain("author");
  });
});
