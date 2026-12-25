import { describe, expect, it } from "vitest";
import { adminStyles, adminTable } from "@/app/admin/admin-styles";

const classes = (value: string) => value.split(/\s+/);

describe("admin form and table styles", () => {
  it("bolds plain span labels but not HeroUI hints and errors, which carry data-slot", () => {
    const field = classes(adminStyles.field);
    expect(field).toContain("[&>span:not([data-slot])]:font-semibold");
    expect(field).not.toContain("[&>span]:font-semibold");
    expect(field).toContain("[&>[data-slot=description]]:text-kb-muted");
  });

  it("keeps a field's label and control at the top when the field beside it is taller", () => {
    expect(classes(adminStyles.field)).toContain("content-start");
  });

  it("aligns every table cell to the top, so short cells line up with the first line of tall ones", () => {
    for (const cell of [adminTable.name, adminTable.cell, adminTable.actions]) expect(classes(cell)).toContain("align-top");
  });

  it("gives the actions cell the full width of a phone card, without a label", () => {
    const actions = classes(adminTable.actions);
    expect(actions).toContain("max-[52rem]:col-span-full");
    expect(actions.some((name) => name.includes("content-[attr(data-label)]"))).toBe(false);
    expect(classes(adminTable.phoneHidden)).toEqual(["max-[52rem]:hidden"]);
  });
});
