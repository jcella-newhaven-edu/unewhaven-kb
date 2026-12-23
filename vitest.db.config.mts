import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL("./", import.meta.url));

// PostgreSQL-backed tests: npm run test:db with TEST_DATABASE_URL set. `npm test` never loads these.
export default defineConfig({
  resolve: {
    alias: [
      // Next.js supplies "server-only" itself; tests load the server modules directly.
      { find: /^server-only$/, replacement: `${root}tests/server-only.ts` },
      { find: /^@\//, replacement: root },
    ],
  },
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
});
