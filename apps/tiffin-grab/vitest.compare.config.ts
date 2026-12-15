import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { nextAliases } from "./vite/next-aliases";

// Runs db/d1/etl/compare-analytics.pg.compare.ts only: no teardown or reseed, so it is safe against any DATABASE_URL.
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL(".", import.meta.url)),
      "server-only": fileURLToPath(new URL("./vitest.server-only-stub.ts", import.meta.url)),
      ...nextAliases(new URL(".", import.meta.url)),
    },
    dedupe: ["@foundry/commons"],
  },
  test: { environment: "node", include: ["db/d1/etl/compare-analytics.pg.compare.ts"], setupFiles: ["./vitest.setup.base.ts"], env: { DATABASE_URL: process.env.DATABASE_URL ?? "", BETTER_AUTH_URL: "http://localhost:3000" } },
});
