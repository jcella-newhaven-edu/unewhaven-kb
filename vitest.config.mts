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
          },
        },
      ],
    },
  }),
);
