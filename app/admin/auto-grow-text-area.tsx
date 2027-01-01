"use client";

import { useLayoutEffect, useRef, type ClipboardEvent, type ComponentProps, type KeyboardEvent } from "react";
import { TextArea } from "@heroui/react";
import { hasAnyControlCharacter } from "@/lib/form-fields";

// Control characters (C0, DEL and C1) other than line breaks, such as the tab between two copied
// spreadsheet cells. The server refuses them in single-line fields (hasAnyControlCharacter).
const controlCharacters = /[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f-\u009f]+/g;

/**
 * Turns line breaks and the spaces around them, and runs of other control characters such as
 * tabs, into single spaces.
 */
export function toSingleLine(value: string) {
  return value.replace(/[^\S\r\n]*[\r\n][\s]*/g, " ").replace(controlCharacters, " ");
}

// What Enter does in a text input: the browser "clicks" the form's first submit button, or does
// nothing if that button is disabled. Without a submit button the form is submitted directly.
function submitLikeEnter(form: HTMLFormElement | null) {
  if (!form) return;
  const submitter = Array.from(form.elements).find((element): element is HTMLButtonElement | HTMLInputElement => (
    (element instanceof HTMLButtonElement || element instanceof HTMLInputElement)
    && (element.type === "submit" || element.type === "image")
  ));
  if (submitter) {
    if (!submitter.disabled) submitter.click();
  } else {
    form.requestSubmit();
  }
}

function supportsFieldSizing() {
  return typeof CSS !== "undefined" && CSS.supports("field-sizing", "content");
}

type AutoGrowTextAreaProps = Omit<ComponentProps<typeof TextArea>, "rows"> & {
  /**
   * A text field whose text wraps instead of scrolling out of sight: Enter does what it does in
   * an input instead of adding a line, and pasted line breaks and tabs become spaces. Pair it with
   * toSingleLine in the field's onChange to catch text dropped in.
   */
  singleLine?: boolean;
};

/**
 * A HeroUI TextArea that grows with its text: with CSS field-sizing where the browser has it, and
 * otherwise by setting its height to fit after each change.
 */
export default function AutoGrowTextArea({ singleLine = false, className = "", onKeyDown, onPaste, ...props }: AutoGrowTextAreaProps) {
  const ref = useRef<HTMLTextAreaElement>(null);

  // Browsers without field-sizing (Firefox and older Safari at the time of writing) get their
  // height set from scrollHeight on input, when the width changes the wrapping, and after a render
  // that changed the value (a reset after saving, or text cleaned in onChange). Each fit forces a
  // layout, so a render with the same value, as when a parent form re-renders on every keystroke
  // elsewhere, doesn't fit again.
  const fit = useRef<(() => void) | null>(null);
  const fittedValue = useRef<string | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || supportsFieldSizing()) return;
    const fitHeight = () => {
      fittedValue.current = element.value;
      element.style.height = "auto";
      element.style.height = `${element.scrollHeight + element.offsetHeight - element.clientHeight}px`;
    };
    fit.current = fitHeight;
    fitHeight();
    element.addEventListener("input", fitHeight);
    let width = element.clientWidth;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth === width) return;
      width = element.clientWidth;
      fitHeight();
    });
    observer.observe(element);
    return () => {
      fit.current = null;
      element.removeEventListener("input", fitHeight);
      observer.disconnect();
    };
  }, []);
  useLayoutEffect(() => {
    if (ref.current && ref.current.value !== fittedValue.current) fit.current?.();
  });

  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    onKeyDown?.(event);
    if (!singleLine || event.defaultPrevented || event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submitLikeEnter(event.currentTarget.form);
  }

  function paste(event: ClipboardEvent<HTMLTextAreaElement>) {
    onPaste?.(event);
    if (!singleLine || event.defaultPrevented) return;
    const text = event.clipboardData.getData("text/plain");
    if (!hasAnyControlCharacter(text)) return;
    event.preventDefault();
    const element = event.currentTarget;
    const cleaned = toSingleLine(text);
    // insertText keeps the browser's undo history and fires the input event React listens for.
    if (!document.execCommand?.("insertText", false, cleaned)) {
      element.setRangeText(cleaned, element.selectionStart, element.selectionEnd, "end");
      element.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }

  return (
    <TextArea
      ref={ref}
      rows={singleLine ? 1 : 2}
      className={`field-sizing-content ${singleLine ? "resize-none" : "resize-y"} ${className}`}
      onKeyDown={keyDown}
      onPaste={paste}
      {...props}
    />
  );
}
