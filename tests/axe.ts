// Runs axe-core on rendered markup in the component tests (jsdom).
import axe from "axe-core";

// jsdom has no layout or styles, so axe can't check contrast; error-styles.ts and globals.css
// record the measured ratios instead. "region" expects a whole page, and these are parts of one.
const rules = { "color-contrast": { enabled: false }, region: { enabled: false } };

/** Lists axe violations in a readable form; an empty list means none were found. */
export async function axeViolations(context: Element = document.body, options: { page?: boolean } = {}) {
  const results = await axe.run(context, {
    rules: options.page ? { "color-contrast": rules["color-contrast"] } : rules,
    resultTypes: ["violations"],
  });
  return results.violations.map(({ id, help, nodes }) => ({
    id,
    help,
    targets: nodes.map((node) => node.target.join(" ")),
  }));
}
