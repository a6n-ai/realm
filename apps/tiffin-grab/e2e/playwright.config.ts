import { randomUUID } from "node:crypto";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { assertDisposableDb } from "../db/disposable-db";
import { PORTED_SPECS } from "./ported-specs";
import { assertPreviewReady } from "./preview-guard";

/** Always resolve from the tiffin-grab package root (where pnpm scripts run). */
const pkg = process.cwd();
const auth = (name: string) => path.join(pkg, "e2e/.auth", name);

// E2E_PREVIEW=1 tests the built Worker (`pnpm cf:build` first) instead of a running `next dev`.
const preview = !!process.env.E2E_PREVIEW;
const previewUrl = "http://localhost:8787";
const START_URL = "http://localhost:8788";
// The cron bearer of this run, made up here so no secret is written down. Workers inherit it from this process.
process.env.E2E_CRON_SECRET ??= randomUUID();

function previewServers() {
  assertPreviewReady(pkg);
  // The specs create and change data, so they must run against the server started here.
  const base = process.env.E2E_BASE_URL;
  if (base && base !== previewUrl) throw new Error(`E2E_BASE_URL must be unset or ${previewUrl} in preview mode, got ${base}`);
  // Without the override wrangler connects to the developer database named in wrangler.jsonc.
  const db = assertDisposableDb(process.env.DATABASE_URL);
  const common = {
    cwd: pkg,
    timeout: 300_000,
    reuseExistingServer: false,
    stdout: "pipe" as const,
    env: { ...(process.env as Record<string, string>), CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: db },
  };
  return [
    {
      ...common,
      // Without --local-upstream wrangler presents requests as the first route (tiffingrab.ca) and
      // sign-in from the browser fails with INVALID_ORIGIN.
      // --config: the Vite build writes .wrangler/deploy/config.json, which redirects an unqualified wrangler command to the TanStack Worker.
      command: "pnpm exec opennextjs-cloudflare preview --port 8787 --local-upstream localhost:8787 --config wrangler.jsonc",
      url: `${previewUrl}/login`,
    },
    // The TanStack Worker (tiffin-grab-start): built, then served by wrangler from its built config.
    // Its own auth URL: otherwise a sign-in from the browser on this port is refused as INVALID_ORIGIN.
    { ...common, command: `pnpm start:build && pnpm start:preview --var BETTER_AUTH_URL:${START_URL} CRON_SECRET:${process.env.E2E_CRON_SECRET}`, url: "http://localhost:8788/cdn-cgi/local/explorer/api/local/workers" },
  ];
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
const portedIn = (area: string) => {
  const files = PORTED_SPECS.filter((spec) => spec.startsWith(`e2e/${area}/`)).map((spec) => spec.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return files.length ? new RegExp(`(${files.join("|")})$`) : /(?!)/;
};
const startTwins = [
  { name: "public-start", testMatch: portedIn("public"), use: { baseURL: START_URL } },
  { name: "admin-start", testMatch: portedIn("admin"), dependencies: ["setup-admin", "setup-customer"], use: { baseURL: START_URL, storageState: auth("admin.json") } },
  { name: "customer-start", testMatch: portedIn("customer"), dependencies: ["setup-customer"], use: { baseURL: START_URL, storageState: auth("customer.json") } },
];

export default defineConfig({
  webServer: preview ? previewServers() : undefined,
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
      // Some admin specs also drive a customer page from the saved customer session.
      dependencies: ["setup-admin", "setup-customer"],
      use: { storageState: auth("admin.json") },
    },
    // The TanStack Worker's pages, in preview mode only (it needs the second web server).
    ...(preview
      ? [{ name: "start", testMatch: /start\/.*\.spec\.ts/, dependencies: ["setup-admin", "setup-customer"], use: { storageState: auth("admin.json") } }]
      : []),
    {
      name: "customer",
      testMatch: /customer\/.*\.spec\.ts/,
      dependencies: ["setup-customer"],
      use: { storageState: auth("customer.json") },
    },
    // The specs in PORTED_SPECS run a second time against the TanStack Worker.
    ...(preview ? startTwins : []),
  ],
  outputDir: path.join(pkg, "e2e/test-results"),
});
