import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { assertDisposableDb } from "../db/disposable-db";
import { assertPreviewReady } from "./preview-guard";

/** Always resolve from the tiffin-grab package root (where pnpm scripts run). */
const pkg = process.cwd();
const auth = (name: string) => path.join(pkg, "e2e/.auth", name);

// E2E_PREVIEW=1 tests the built Worker (`pnpm cf:build` first) instead of a running `next dev`.
const preview = !!process.env.E2E_PREVIEW;
const previewUrl = "http://localhost:8787";

function previewServer() {
  assertPreviewReady(pkg);
  // The specs create and change data, so they must run against the server started here.
  const base = process.env.E2E_BASE_URL;
  if (base && base !== previewUrl) throw new Error(`E2E_BASE_URL must be unset or ${previewUrl} in preview mode, got ${base}`);
  // Without the override wrangler connects to the developer database named in wrangler.jsonc.
  const db = assertDisposableDb(process.env.DATABASE_URL);
  return {
    // Without --local-upstream wrangler presents requests as the first route (tiffingrab.ca) and
    // sign-in from the browser fails with INVALID_ORIGIN.
    command: "pnpm exec opennextjs-cloudflare preview --port 8787 --local-upstream localhost:8787",
    url: `${previewUrl}/login`,
    cwd: pkg,
    stdout: "pipe" as const,
    timeout: 300_000,
    reuseExistingServer: false,
    env: { ...(process.env as Record<string, string>), CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: db },
  };
}

/**
 * Realm / tiffin-grab Playwright E2E framework.
 *
 *   pnpm --filter tiffin-grab test:e2e
 *   pnpm --filter tiffin-grab test:e2e -- --project=admin
 *   pnpm --filter tiffin-grab test:e2e -- --grep "New inquiry"
 *
 * Unit / component tests: Vitest (`pnpm test`).
 * Browser E2E (every feature surface): Playwright (this config).
 */
export default defineConfig({
  webServer: preview ? previewServer() : undefined,
  globalSetup: preview ? path.join(pkg, "e2e/preview-db.ts") : undefined,
  testDir: path.join(pkg, "e2e"),
  testIgnore: ["**/__tests__/**"],
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : 2,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [
    ["list"],
    ["html", { open: "never", outputFolder: path.join(pkg, "e2e/playwright-report") }],
    // Skip reasons are in the json only; the list reporter hides them.
    ["json", { outputFile: path.join(pkg, "e2e/playwright-results.json") }],
  ],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? (preview ? previewUrl : "http://localhost:3000"),
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    ...devices["Desktop Chrome"],
    viewport: { width: 1440, height: 900 },
  },
  projects: [
    { name: "setup-admin", testMatch: /auth\.setup\.admin\.ts/ },
    { name: "setup-customer", testMatch: /auth\.setup\.customer\.ts/ },
    { name: "public", testMatch: /public\/.*\.spec\.ts/ },
    {
      name: "admin",
      testMatch: /admin\/.*\.spec\.ts/,
      dependencies: ["setup-admin"],
      use: { storageState: auth("admin.json") },
    },
    {
      name: "customer",
      testMatch: /customer\/.*\.spec\.ts/,
      dependencies: ["setup-customer"],
      use: { storageState: auth("customer.json") },
    },
  ],
  outputDir: path.join(pkg, "e2e/test-results"),
});
