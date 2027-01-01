// A window of a chosen width for the component tests: jsdom's own matchMedia (tests/dom-setup.ts)
// matches nothing.
import { vi } from "vitest";

/** Makes matchMedia match only the given query, such as "(width >= 64rem)", or none at all. */
export function stubMatchMedia(matching: string | null) {
  return vi.spyOn(window, "matchMedia").mockImplementation((query: string) => ({
    matches: query === matching, media: query, onchange: null, addListener() {}, removeListener() {},
    addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
  }));
}
