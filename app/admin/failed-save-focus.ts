"use client";

import { useEffect, useRef, type RefObject } from "react";

type SaveResult = { error?: string; fieldErrors?: Record<string, string> };

function focused(element: HTMLElement) {
  element.focus();
  return document.activeElement === element;
}

/**
 * Puts keyboard focus where the person can fix a save the server refused. While a form saves, its
 * fields are disabled, and so is a submit button among them, which drops focus to the page. When the
 * refusal comes back, focus goes to the first field marked invalid, or, when the error isn't about a
 * field, to the form's first error message, unless focus is still on something in the form, such as
 * a pending submit button, where the person can try again. Each result is handled once, so showing a
 * page again that Next.js kept hidden doesn't move focus.
 */
export function useFocusAfterFailedSave(form: RefObject<HTMLFormElement | null>, result: SaveResult) {
  const handled = useRef(result);
  useEffect(() => {
    if (handled.current === result) return;
    handled.current = result;
    const element = form.current;
    if (!element || (!result.error && !Object.keys(result.fieldErrors ?? {}).length)) return;

    for (const field of element.querySelectorAll<HTMLElement>('[aria-invalid="true"]')) {
      if (focused(field)) return;
    }
    const active = document.activeElement;
    if (active instanceof HTMLElement && element.contains(active) && !active.matches(":disabled")) return;
    const message = element.querySelector<HTMLElement>('[role="alert"]');
    if (!message) return;
    if (!message.hasAttribute("tabindex")) message.tabIndex = -1;
    focused(message);
  }, [form, result]);
}
