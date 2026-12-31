import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL("./", import.meta.url));

// What the unit tests (vitest.config.mts) and the PostgreSQL tests (vitest.db.config.mts) share.
export default defineConfig({
  resolve: {
    alias: [
      // Next.js supplies "server-only" itself; tests load the server modules directly.
      { find: /^server-only$/, replacement: `${root}tests/server-only.ts` },
      { find: /^@\//, replacement: root },
    ],
  },
  test: {
    // A zone other than UTC, so tests catch code that uses local time where it should use UTC.
    env: { TZ: "America/New_York" },
  },
});
