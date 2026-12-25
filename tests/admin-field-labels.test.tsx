import { Description, FieldError, Input, Label, TextField } from "@heroui/react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import AdminSelect from "@/app/admin/admin-select";
import { adminStyles } from "@/app/admin/admin-styles";

// The child selectors that adminStyles.field makes bold, e.g. "[&>label]:font-semibold" -> "label".
const boldChildren = adminStyles.field
  .split(/\s+/)
  .map((name) => /^\[&>(.+)\]:font-semibold$/.exec(name)?.[1])
  .filter((selector): selector is string => !!selector)
  .map((selector) => selector.replaceAll("_", " "));

function isBold(element: HTMLElement) {
  const field = element.parentElement!;
  // Only the field's own children are styled, so check it is one.
  expect(field.className).toContain(adminStyles.field);
  return boldChildren.some((selector) => Array.from(field.querySelectorAll(`:scope > ${selector}`)).includes(element));
}

describe("admin field labels", () => {
  it("bolds the labels of text fields and selects alike, but not their hints or errors", () => {
    render(
      <>
        <TextField className={adminStyles.field} isInvalid>
          <Label>Title</Label>
          <Input />
          <Description>Shown on the topic page.</Description>
          <FieldError>Enter a title.</FieldError>
        </TextField>
        <AdminSelect
          label="Parent topic"
          options={[{ value: "", label: "None" }, { value: "wifi", label: "Wi-Fi & Network" }]}
          value=""
          onChange={() => undefined}
          description="Subtopics show under their parent."
          error="Choose a topic."
        />
      </>,
    );

    expect(boldChildren.length).toBeGreaterThan(0);
    // HeroUI renders the Select's label as a span, the text field's as a label.
    const selectLabel = screen.getByText("Parent topic", { selector: "[data-slot=label]" });
    expect(selectLabel.tagName).toBe("SPAN");
    expect(isBold(selectLabel)).toBe(true);
    expect(isBold(screen.getByText("Title", { selector: "[data-slot=label]" }))).toBe(true);

    for (const text of ["Shown on the topic page.", "Enter a title.", "Subtopics show under their parent.", "Choose a topic."]) {
      expect(isBold(screen.getByText(text))).toBe(false);
    }
  });
});
