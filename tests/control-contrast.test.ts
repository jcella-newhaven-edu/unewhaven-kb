import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// jsdom can't measure contrast (see tests/axe.ts), so this checks the colour tokens in
// app/globals.css that outlined controls rely on, in both themes.
const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

function block(selector: string) {
  const start = css.indexOf(`${selector} {`);
  return css.slice(start, css.indexOf("\n}", start));
}

function declarations(text: string) {
  return new Map([...text.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
}

const palette = declarations(block("@theme static"));
const themes = { light: declarations(block(":root")), dark: new Map([...declarations(block(":root")), ...declarations(block(".dark"))]) };

function hex(theme: keyof typeof themes, name: string): string {
  const value = themes[theme].get(name) ?? palette.get(name);
  if (!value) throw new Error(`${name} is not set in the ${theme} theme`);
  const reference = value.match(/^var\((--[\w-]+)\)$/);
  return reference ? hex(theme, reference[1]) : value;
}

function luminance(color: string) {
  const [r, g, b] = [1, 3, 5].map((index) => parseInt(color.slice(index, index + 2), 16) / 255)
    .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a: string, b: string) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

describe.each(["light", "dark"] as const)("outlined controls in the %s theme", (theme) => {
  // The page and table rows, the admin menu bar, and a hovered control.
  const surfaces = ["--background", "--kb-panel", "--kb-hover"];

  it("have an edge that stands out at 3:1 (WCAG 1.4.11)", () => {
    for (const surface of surfaces) {
      expect(ratio(hex(theme, "--kb-control-line"), hex(theme, surface)), surface).toBeGreaterThanOrEqual(3);
    }
  });

  it("have heading-coloured labels and icons at 4.5:1", () => {
    for (const surface of surfaces) {
      expect(ratio(hex(theme, "--kb-heading"), hex(theme, surface)), surface).toBeGreaterThanOrEqual(4.5);
    }
  });
});
