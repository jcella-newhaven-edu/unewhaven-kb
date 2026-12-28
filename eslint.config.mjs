import { defineConfig } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Class names keep to the design scale in app/globals.css: Tailwind's font weights (font-medium,
// font-semibold, font-bold, font-extrabold), which match Avenir Next's real faces on Macs, and the
// named breakpoints instead of written-out widths.
const scaleMessage = "Use the design scale (app/globals.css): Tailwind's font weights and the named breakpoints, not arbitrary values.";
const offScale = "/font-\\[\\d+\\]|(^|[\\s:])(min|max)-\\[\\d+(\\.\\d+)?(rem|px)\\]:/";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        { selector: `Literal[value=${offScale}]`, message: scaleMessage },
        { selector: `TemplateElement[value.raw=${offScale}]`, message: scaleMessage },
      ],
    },
  },
]);

export default eslintConfig;
