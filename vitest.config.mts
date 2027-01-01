import { defineConfig, mergeConfig } from "vitest/config";
import shared from "./vitest.shared.mjs";

export default mergeConfig(
  shared,
  defineConfig({
    test: {
      // Each project inherits the shared aliases and time zone and keeps its own environment.
      projects: [
        {
          extends: true,
          test: {
            name: "unit",
            environment: "node",
            include: ["tests/**/*.test.ts"],
          },
        },
        {
          extends: true,
          test: {
            name: "components",
            environment: "jsdom",
            include: ["tests/**/*.test.tsx"],
            setupFiles: ["tests/dom-setup.ts"],
            // Rendering TipTap, typing with user-event and running axe is slow but correct on a
            // busy machine or CI runner, so allow more than the default 5 seconds.
            testTimeout: 15_000,
          },
        },
      ],
    },
  }),
);
