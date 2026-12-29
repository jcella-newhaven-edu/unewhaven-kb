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
  const code = text.replace(/\/\*[\s\S]*?\*\//g, "");
  return new Map([...code.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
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
  // The page and table rows, table headers, and a hovered control.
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

// components/AudienceChip.tsx, HeroUI's Chip in the site's colours: heading-coloured text and icon
// on the highlight fill, with a line edge only as decoration (the text says who the guide is for).
// The search page's chosen Audience and Topic choices use the same text on the same fill.
describe.each(["light", "dark"] as const)("the audience chip in the %s theme", (theme) => {
  it("has heading-coloured text at 4.5:1 on its fill", () => {
    expect(ratio(hex(theme, "--kb-heading"), hex(theme, "--kb-highlight"))).toBeGreaterThanOrEqual(4.5);
  });
});

/** A colour at `alpha` over another, as Tailwind's bg-color/40 paints it. */
function over(color: string, alpha: number, background: string) {
  const channel = (value: string, index: number) => parseInt(value.slice(index, index + 2), 16);
  return `#${[1, 3, 5].map((index) => Math.round(channel(color, index) * alpha + channel(background, index) * (1 - alpha))
    .toString(16).padStart(2, "0")).join("")}`;
}

// components/Highlighted.tsx: a search result's matching words, heading-coloured on the gold at 40%
// over the page in the light theme and 30% in the dark one, on the page and in the search dialog.
describe.each([["light", 0.4], ["dark", 0.3]] as const)("matching words in search results in the %s theme", (theme, alpha) => {
  it("have heading-coloured text at 4.5:1 on the gold tint", () => {
    for (const surface of ["--background", "--kb-hover"]) {
      const tint = over(hex(theme, "--color-unh-secondary"), alpha, hex(theme, surface));
      expect(ratio(hex(theme, "--kb-heading"), tint), surface).toBeGreaterThanOrEqual(4.5);
    }
  });
});

// The current admin tab (adminStyles.tab) is filled with HeroUI's --segment, the colour of its
// selected tab, which app/globals.css doesn't override: white in light, an oklch grey in dark. Like
// HeroUI's, it has no outline; its bold label is what marks it beyond the fill.
const heroui = readFileSync(new URL("../node_modules/@heroui/styles/dist/themes/default/variables.css", import.meta.url), "utf8");

function heroColor(name: string, occurrence: number): string {
  const value = [...heroui.matchAll(new RegExp(`${name}:\\s*([^;]+);`, "g"))][occurrence]?.[1].trim();
  if (!value) throw new Error(`HeroUI doesn't set ${name}`);
  const reference = value.match(/^var\((--[\w-]+)\)$/);
  return reference ? heroColor(reference[1], 0) : oklchToHex(value);
}

function oklchToHex(value: string) {
  const parts = value.match(/^oklch\(([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\)$/);
  if (!parts) throw new Error(`Can't read ${value}`);
  const lightness = Number(parts[1]) / (parts[2] ? 100 : 1);
  const [chroma, hue] = [Number(parts[3]), (Number(parts[4]) * Math.PI) / 180];
  const [a, b] = [chroma * Math.cos(hue), chroma * Math.sin(hue)];
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return `#${linear.map((channel) => {
    const clamped = Math.min(1, Math.max(0, channel));
    const encoded = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
    return Math.round(encoded * 255).toString(16).padStart(2, "0");
  }).join("")}`;
}

describe.each([["light", 0], ["dark", 1]] as const)("the current admin tab in the %s theme", (theme, occurrence) => {
  const fill = heroColor("--segment", occurrence);

  it("reads HeroUI's selected-tab fill", () => {
    expect(fill).toBe(theme === "light" ? "#ffffff" : "#46464c");
  });

  it("has heading-coloured text and muted counts at 4.5:1", () => {
    expect(ratio(hex(theme, "--kb-heading"), fill)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(hex(theme, "--kb-muted"), fill)).toBeGreaterThanOrEqual(4.5);
  });
});

// HeroUI's fields, error text, placeholders and muted labels in the site's colours (app/globals.css):
// HeroUI's fields have no edge, and its red, placeholder grey and muted grey are under 4.5:1 here.
describe.each(["light", "dark"] as const)("form fields and messages in the %s theme", (theme) => {
  const surfaces = ["--background", "--kb-panel", "--kb-hover"];

  it("give every HeroUI field a 1px edge at 3:1 (WCAG 1.4.11)", () => {
    expect(themes[theme].get("--field-border-width")).toBe("1px");
    for (const surface of surfaces) {
      expect(ratio(hex(theme, "--field-border"), hex(theme, surface)), surface).toBeGreaterThanOrEqual(3);
    }
  });

  it("have error text, placeholders and HeroUI's muted text at 4.5:1", () => {
    for (const name of ["--danger", "--kb-danger-text", "--field-placeholder", "--muted"]) {
      for (const surface of surfaces) {
        expect(ratio(hex(theme, name), hex(theme, surface)), `${name} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("have warning and success text at 4.5:1", () => {
    for (const name of theme === "light" ? ["--kb-warning-text", "--kb-success-text", "--warning-soft-foreground", "--success-soft-foreground", "--danger-soft-foreground"] : ["--kb-success-text"]) {
      for (const surface of surfaces) {
        expect(ratio(hex(theme, name), hex(theme, surface)), `${name} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

// HeroUI's Input colours its placeholder with --field-placeholder, but its SearchField sets no
// placeholder colour, which left the browser's half-transparent text (3.4:1 on white).
describe("SearchField placeholders", () => {
  it("use the theme's placeholder colour, fully opaque, like HeroUI's Input", () => {
    const rule = css.match(/\.search-field__input::placeholder\s*\{([^}]*)\}/);
    expect(rule, "a .search-field__input::placeholder rule in app/globals.css").not.toBeNull();
    expect(rule![1]).toMatch(/color:\s*var\(--field-placeholder\);/);
    expect(rule![1]).toMatch(/opacity:\s*1;/);
  });
});

// The editor's alert blocks sit on a tinted callout, where --kb-control-line is only 2.7–3:1. Their
// fields use a stronger edge, mixed toward the heading colour, measured at 3.7:1 or more on every
// callout tint in both themes.
describe("fields on an editor callout", () => {
  it("use the stronger control edge, mixed from the theme's own colours so it follows dark mode", () => {
    const root = declarations(block(":root"));
    expect(root.get("--kb-control-line-strong")).toBe("color-mix(in oklab, var(--kb-control-line) 80%, var(--kb-heading))");
    const nodes = readFileSync(new URL("../app/admin/articles/editor-nodes.tsx", import.meta.url), "utf8");
    expect(nodes).toContain("[--field-border:var(--kb-control-line-strong)]");
  });
});
