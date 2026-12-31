import { defineConfig, mergeConfig } from "vitest/config";
import shared from "./vitest.shared.mjs";

// PostgreSQL-backed tests: npm run test:db with TEST_DATABASE_URL set. `npm test` never loads these.
// They take the shared aliases and the non-UTC time zone from vitest.shared.mts.
export default mergeConfig(
  shared,
  defineConfig({
    test: {
      environment: "node",
      include: ["tests-db/**/*.test.ts"],
      globalSetup: ["tests-db/global-setup.ts"],
      setupFiles: ["tests-db/setup.ts"],
      // The files share one database, so run them one at a time.
      fileParallelism: false,
      testTimeout: 30_000,
      hookTimeout: 60_000,
    },
  }),
);
