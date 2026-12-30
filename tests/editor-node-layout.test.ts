import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The body's blocks in the editor (app/admin/articles/editor-nodes.tsx): on phones, where Remove is
// a 44px button, it must stay beside what it removes instead of dropping to a row of its own.
const source = readFileSync(new URL("../app/admin/articles/editor-nodes.tsx", import.meta.url), "utf8");
const constant = (name: string) => source.match(new RegExp(`const ${name} = "([^"]+)";`))?.[1].split(/\s+/) ?? [];

describe("the editor's block controls", () => {
  it("put a field's label over it on phones, so the field and its Remove button share one row", () => {
    const field = constant("nodeField");
    // Two columns on phones, the field and Remove, with the label across both; three from sm.
    expect(field).toEqual(expect.arrayContaining([
      "grid",
      "grid-cols-[minmax(0,1fr)_auto]",
      "sm:grid-cols-[auto_minmax(0,1fr)_auto]",
      "[&>label]:col-span-full",
      "sm:[&>label]:col-span-1",
      "[&>input]:min-w-0",
      "[&>p]:col-span-full",
    ]));
    expect(field).not.toContain("flex-wrap");
  });

  it("keeps a tab group's or accordion's Add and Remove together at the end of its header, on the name's row", () => {
    // Two columns, the name and the buttons, so on a phone the buttons never drop under the name;
    // the name wraps beside them instead.
    expect(constant("nodeToolbar")).toEqual(expect.arrayContaining(["grid", "grid-cols-[minmax(0,1fr)_auto]"]));
    expect(constant("nodeToolbar")).not.toContain("flex-wrap");
    expect(constant("nodeButtons")).toContain("flex");
    expect(source).toMatch(/<div className=\{nodeButtons\}>[\s\S]*?<Button[\s\S]*?\{addLabel\}<\/span>\s*<\/Button>[\s\S]*?<RemoveNodeButton label=\{deleteLabel\}/);
  });

  it("makes Add a 44px icon below sm, where its label stays the button's name", () => {
    // "Tabbed content" and two 44px buttons fit a 375px phone's block; with Add's label they don't.
    expect(constant("addButton")).toEqual(expect.arrayContaining(["touch:h-11", "max-sm:w-11", "max-sm:px-0"]));
    expect(constant("addText")).toEqual(["max-sm:sr-only"]);
  });
});
