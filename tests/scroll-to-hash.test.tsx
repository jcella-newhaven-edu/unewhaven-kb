import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ScrollToHash } from "@/app/admin/versions/scroll-to-hash";

const scrollIntoView = vi.fn();
const original = Element.prototype.scrollIntoView;

beforeEach(() => {
  scrollIntoView.mockReset();
  Element.prototype.scrollIntoView = scrollIntoView;
});

afterEach(() => {
  Element.prototype.scrollIntoView = original;
  window.history.replaceState(null, "", "/");
});

describe("ScrollToHash", () => {
  it("scrolls to the version the address names once it has rendered", () => {
    window.history.replaceState(null, "", "/admin/versions#v0.5.0");
    render(<><h2 id="v0.5.0">0.5.0</h2><ScrollToHash /></>);
    expect(scrollIntoView).toHaveBeenCalledOnce();
    expect(scrollIntoView.mock.contexts[0]).toHaveProperty("id", "v0.5.0");
  });

  it("looks up a malformed hash as typed instead of crashing the page", () => {
    window.history.replaceState(null, "", "/admin/versions#%E0");
    expect(() => render(<><h2 id="%E0">Odd</h2><ScrollToHash /></>)).not.toThrow();
    expect(scrollIntoView.mock.contexts[0]).toHaveProperty("id", "%E0");
  });
});
