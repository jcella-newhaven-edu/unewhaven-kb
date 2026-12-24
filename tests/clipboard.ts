// Replaces navigator.clipboard for one test. Call it after userEvent.setup(), which attaches
// its own clipboard stub. The original is put back after the test.
import { afterEach } from "vitest";

let original: PropertyDescriptor | undefined;
let replaced = false;

export function setClipboard(clipboard: Pick<Clipboard, "writeText"> | undefined) {
  if (!replaced) {
    original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    replaced = true;
  }
  Object.defineProperty(navigator, "clipboard", { value: clipboard, configurable: true, writable: true });
}

afterEach(() => {
  if (!replaced) return;
  if (original) Object.defineProperty(navigator, "clipboard", original);
  else delete (navigator as { clipboard?: unknown }).clipboard;
  original = undefined;
  replaced = false;
});
