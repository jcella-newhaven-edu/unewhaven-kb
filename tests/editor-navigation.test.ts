import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { editorNavigationEvent, requestEditorNavigation } from "@/lib/editor-navigation";

describe("requestEditorNavigation", () => {
  let target: EventTarget;

  beforeEach(() => {
    // Only dispatchEvent is used, so a plain EventTarget stands in for window.
    target = new EventTarget();
    vi.stubGlobal("window", target);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("navigates when no editor is listening", () => {
    const leave = vi.fn();
    requestEditorNavigation(leave);
    expect(leave).toHaveBeenCalledOnce();
  });

  it("lets an editor hold the navigation and continue it later", () => {
    const leave = vi.fn();
    let held: (() => void) | undefined;
    target.addEventListener(editorNavigationEvent, (event) => {
      event.preventDefault();
      held = (event as CustomEvent<() => void>).detail;
    });

    requestEditorNavigation(leave);
    expect(leave).not.toHaveBeenCalled();
    held?.();
    expect(leave).toHaveBeenCalledOnce();
  });

  it("navigates when a listener does not cancel", () => {
    const leave = vi.fn();
    target.addEventListener(editorNavigationEvent, () => {});
    requestEditorNavigation(leave);
    expect(leave).toHaveBeenCalledOnce();
  });
});
