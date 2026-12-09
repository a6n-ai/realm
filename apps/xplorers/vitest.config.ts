import { defineConfig } from "vitest/config";
import path from "node:path";
import { nextAliases } from "./vite/next-aliases";

export default defineConfig({
  resolve: {
    // The build's next/* map, so tests run against lib/web like the app does.
    alias: { "@": path.resolve(__dirname, "."), ...nextAliases(new URL(".", import.meta.url)) },
  },
  test: {
    // The integration tests share one local DB and park/restore shared rows
    // (active discounts, event payouts); run files one at a time so they can't collide.
    fileParallelism: false,
    env: {
      DATABASE_URL: process.env.DATABASE_URL ?? "postgres://localhost:5432/xplorers_test",
      BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET ?? "xplorers-test-secret-xplorers-test-secret",
      BETTER_AUTH_URL: process.env.BETTER_AUTH_URL ?? "http://localhost:3002",
    },
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          environment: "node",
          // app/ covers route-level tests like accept-invitation's actions — without it
          // those test files are silently skipped by `pnpm turbo test`.
          include: ["lib/**/*.test.ts", "db/**/*.test.ts", "app/**/*.test.ts", "__tests__/**/*.test.ts", "src/**/*.test.ts", "vite/**/*.test.ts"],
        },
      },
      { extends: true, test: { name: "jsdom", environment: "jsdom", include: ["**/*.test.tsx"], exclude: ["node_modules/**", "dist/**", ".next/**", ".open-next/**"] } },
    ],
  },
});
