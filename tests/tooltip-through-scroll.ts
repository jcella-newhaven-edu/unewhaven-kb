// Checks that an admin icon control's tooltip outlasts the scroll that brings it into view when
// it's reached with Tab (app/admin/icon-tooltip.tsx), and that Escape still closes it.
import { act, fireEvent, screen } from "@testing-library/react";
import { expect } from "vitest";

export const wait = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

/** Gives the control keyboard focus, as from Tab: a tooltip opens on focus only when the focus ring shows. */
export async function keyboardFocus(control: HTMLElement) {
  fireEvent.keyDown(document.body, { key: "Tab" });
  act(() => control.focus());
  await wait(50);
}

/**
 * Focuses the control with the keyboard, scrolls (the page, or the given box around it), and
 * expects its tooltip to close with the scroll, as React Aria closes it, then open again once the
 * page is still; Escape then closes it for good.
 */
export async function expectTooltipThroughScroll(control: HTMLElement, name: string, scrolled: Window | Element = window) {
  await keyboardFocus(control);
  expect(screen.getByRole("tooltip").textContent, name).toBe(name);
  fireEvent.scroll(scrolled);
  await wait(0);
  expect(screen.queryByRole("tooltip"), name).toBeNull();
  await wait(300);
  expect(screen.queryByRole("tooltip")?.textContent, `${name} after the scroll`).toBe(name);

  fireEvent.keyDown(control, { key: "Escape" });
  await wait(300);
  expect(screen.queryByRole("tooltip"), `${name} after Escape`).toBeNull();
}
