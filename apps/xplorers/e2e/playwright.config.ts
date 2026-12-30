import { randomUUID } from "node:crypto";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const pkg = process.cwd();
export const PREVIEW_URL = "http://localhost:8789";

// Made up per run so no secret is written down; the specs and the Worker inherit them from this process.
process.env.E2E_ADMIN_PASSWORD ??= randomUUID();
process.env.E2E_FAMILY_PASSWORD ??= randomUUID();
const authSecret = `${randomUUID()}${randomUUID()}`;

// Local only (not in CI). Builds the Worker, seeds a fresh local D1, serves it with workerd. `pnpm test:e2e`.
const D1_DIR = "e2e/.d1";

export default defineConfig({
  testDir: path.join(pkg, "e2e"),
  testMatch: /.*\.spec\.ts/,
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  outputDir: path.join(pkg, "e2e/test-results"),
  use: { baseURL: PREVIEW_URL, ...devices["Desktop Chrome"], trace: "retain-on-failure" },
  webServer: {
    cwd: pkg,
    timeout: 300_000,
    reuseExistingServer: false,
    stdout: "pipe",
    env: {
      ...(process.env as Record<string, string>),
      NODE_OPTIONS: "--max-old-space-size=4096",
      NEXT_PUBLIC_SITE_URL: "https://xplorers.a6n.ai",
      // Empty = same origin; otherwise a .env.local value (localhost:3002) is baked into the browser bundle and sign-in posts there.
      NEXT_PUBLIC_BETTER_AUTH_URL: "",
      D1_PERSIST_DIR: D1_DIR,
      E2E_AUTH_SECRET: authSecret,
    },
    // The build copies .env.local into dist/server/.dev.vars, and that beats wrangler vars: replace it with this run's own.
    command: [
      "pnpm start:build",
      `node -e "fs.rmSync('${D1_DIR}',{recursive:true,force:true})"`,
      `pnpm exec wrangler d1 migrations apply DB --local -c wrangler.production.jsonc --persist-to ${D1_DIR}`,
      "pnpm exec tsx e2e/seed.ts",
      `printf 'BETTER_AUTH_URL=${PREVIEW_URL}\\nBETTER_AUTH_SECRET=%s\\nNODE_ENV=development\\n' "$E2E_AUTH_SECRET" > dist/server/.dev.vars`,
      `pnpm start:preview --persist-to ${D1_DIR}`,
    ].join(" && "),
    url: `${PREVIEW_URL}/api/health`,
  },
});
