import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The 44px rules app/globals.css adds to HeroUI's own parts on phones and touch screens (the touch:
// variant). jsdom doesn't apply the stylesheet, so this reads the rules themselves.
const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

function rule(selectors: string) {
  const start = css.indexOf(selectors);
  expect(start, selectors).toBeGreaterThan(-1);
  const open = css.indexOf("{", start);
  let depth = 0;
  for (let index = open; index < css.length; index++) {
    if (css[index] === "{") depth++;
    if (css[index] === "}" && --depth === 0) return css.slice(open + 1, index);
  }
  throw new Error(`${selectors} isn't closed`);
}

describe("touch sizes for HeroUI's parts", () => {
  it("make every field 44px, a field with a prefix (InputGroup) included", () => {
    const body = rule(".input,\n  .input-group,\n  .select__trigger,\n  .search-field__group");
    expect(body).toMatch(/@variant touch\s*\{\s*min-height:\s*2\.75rem;/);
  });

  it("make a dialog's X a 44px circle, centred where HeroUI's 24px one was", () => {
    const body = rule(".modal__close-trigger,\n  .alert-dialog__close-trigger");
    const touch = body.slice(body.indexOf("@variant touch"));
    for (const declaration of ["width: 2.75rem", "height: 2.75rem", "border-radius: 9999px", "inset-inline-end: 0.375rem", "top: 0.375rem"]) {
      expect(touch).toContain(`${declaration};`);
    }
  });

  it("make the buttons along a dialog's bottom 44px tall", () => {
    const body = rule(".modal__footer .button,\n  .alert-dialog__footer .button");
    expect(body).toMatch(/@variant touch\s*\{\s*height:\s*2\.75rem;/);
  });
});
