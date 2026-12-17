import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// One drizzle-orm copy, so the D1 schema and the foundry column factories agree on table types.
const APP = fileURLToPath(new URL("./", import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      { find: /^drizzle-orm(\/.*)?$/, replacement: `${APP}node_modules/drizzle-orm$1` },
      { find: "server-only", replacement: `${APP}vitest.server-only-stub.ts` },
      { find: /^@\//, replacement: APP },
    ],
  },
  test: { include: ["db/d1/**/*.test.ts", "lib/**/*.d1.test.ts"], testTimeout: 120_000, hookTimeout: 120_000, fileParallelism: false },
});
