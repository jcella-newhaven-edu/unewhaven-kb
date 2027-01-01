// Setup for the component tests, which run in jsdom.
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// Tell React that updates are wrapped in act(), as Testing Library does.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Testing Library waits on setTimeout after each user-event call and only advances that
// timer itself when it sees Jest's fake timers. Expose Vitest's clock under that name so
// tests that fake setTimeout don't hang.
(globalThis as { jest?: unknown }).jest = {
  advanceTimersByTime: (ms: number) => vi.advanceTimersByTime(ms),
};

// jsdom has no layout. React Aria and ProseMirror call these browser APIs, so stub them
// with inert versions. Each stub is added only when jsdom lacks the API.
class InertObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() { return []; }
}

if (!("ResizeObserver" in window)) {
  Object.defineProperty(window, "ResizeObserver", { configurable: true, writable: true, value: InertObserver });
}
if (!("IntersectionObserver" in window)) {
  Object.defineProperty(window, "IntersectionObserver", { configurable: true, writable: true, value: InertObserver });
}
if (typeof window.matchMedia !== "function") {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string): MediaQueryList => ({
      matches: false,
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent: () => false,
    }),
  });
}
if (typeof Element.prototype.scrollIntoView !== "function") {
  Element.prototype.scrollIntoView = function scrollIntoView() {};
}

const emptyRect = () => new DOMRect(0, 0, 0, 0);
const emptyRectList = (): DOMRectList => {
  const list = [] as unknown as DOMRectList & DOMRect[];
  Object.defineProperty(list, "item", { value: () => null });
  return list;
};
if (typeof Range.prototype.getBoundingClientRect !== "function") {
  Range.prototype.getBoundingClientRect = emptyRect;
}
if (typeof Range.prototype.getClientRects !== "function") {
  Range.prototype.getClientRects = emptyRectList;
}
if (typeof document.elementFromPoint !== "function") {
  document.elementFromPoint = () => null;
}

afterEach(() => {
  cleanup();
  // jsdom's rendering (requestAnimationFrame, focus fixup) waits on the global setTimeout. One it
  // set while a test faked the clock would go with the fake clock and leave it waiting for good,
  // so no later test in the file would get a frame. Run what's pending first.
  if (vi.isFakeTimers()) vi.runOnlyPendingTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.documentElement.className = "";
  document.documentElement.removeAttribute("data-theme-transition");
});
