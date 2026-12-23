import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { nextAliases } from "./vite/next-aliases";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const SKIP_DIRS = new Set(["node_modules", ".next", "dist", "skeleton-audit", ".turbo"]);
// The D1 suite (db/d1, *.d1.test.ts) needs a local D1; vitest.d1.config.ts runs it.
const SKIP_FILE = /^e2e\/.*\.spec\.ts$|^e2e\/auth\.setup|^db\/d1\/|\.d1\.test\.tsx?$/;
// Files that swap modules or globals need their own module copy; the rest share one per worker.
const SWAPS_MODULES = /vi\.(mock|unmock|doMock|doUnmock|stubGlobal|stubEnv)\(/;

function testFiles(dir = ROOT): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.isDirectory()) return SKIP_DIRS.has(e.name) || e.name.startsWith(".") ? [] : testFiles(join(dir, e.name));
    const rel = relative(ROOT, join(dir, e.name));
    return /\.test\.tsx?$/.test(e.name) && !SKIP_FILE.test(rel) ? [rel] : [];
  });
}
const files = testFiles().map((f) => ({ f, src: readFileSync(join(ROOT, f), "utf8") }));
const mockedFiles = files.filter((x) => SWAPS_MODULES.test(x.src)).map((x) => x.f);
const sharedFiles = files.filter((x) => !SWAPS_MODULES.test(x.src)).map((x) => x.f);

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL(".", import.meta.url)),
      // The real package throws outside a Next server build.
      "server-only": fileURLToPath(new URL("./vitest.server-only-stub.ts", import.meta.url)),
      // The build's alias map: a shared package's `next/navigation` and the app's `@/lib/web/navigation` are one module,
      // so one vi.mock reaches both.
      ...nextAliases(new URL(".", import.meta.url)),
    },
    dedupe: ["@foundry/commons"],
  },
  test: {
    environment: "node",
    env: {
      // Always set in deployed envs. Without it better-auth has no baseURL for a
      // server-side auth.api call (no request to infer one from), and magic-link
      // issuance throws on `new URL("")`.
      BETTER_AUTH_URL: process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
    },
    // Two projects: tests that swap modules or globals get their own module copy, the rest share one per worker.
    // The D1 suite (db/d1, lib/**/*.d1.test.ts) runs through vitest.d1.config.ts.
    projects: [
      { extends: true, test: { name: "unit", include: sharedFiles, setupFiles: ["./vitest.setup.base.ts"], isolate: false } },
      { extends: true, test: { name: "unit-mocked", include: mockedFiles, setupFiles: ["./vitest.setup.base.ts"] } },
    ],
  },
});
