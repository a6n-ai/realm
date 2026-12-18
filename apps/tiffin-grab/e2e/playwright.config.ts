import { randomUUID } from "node:crypto";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { assertDisposableDb } from "../db/disposable-db";
import { START_URL } from "./helpers/start-url";

/** Always resolve from the tiffin-grab package root (where pnpm scripts run). */
const pkg = process.cwd();
const auth = (name: string) => path.join(pkg, "e2e/.auth", name);

// E2E_PREVIEW=1 builds the Worker (`pnpm start:build`) and serves it with workerd; without it the specs run against a running `pnpm start:dev`.
const preview = !!process.env.E2E_PREVIEW || !!process.env.E2E_D1;
// E2E_D1=1: the Worker runs on a local D1 kept in .wrangler/e2e (seeded by scripts/d1/seed-e2e.mts); there is no Postgres.
const d1 = !!process.env.E2E_D1;
// The cron bearer of this run, made up here so no secret is written down. The Worker inherits it from this process.
process.env.E2E_CRON_SECRET ??= randomUUID();

function previewServers() {
  // The specs create and change data, so they must run against the server started here.
  const base = process.env.E2E_BASE_URL;
  if (base && base !== START_URL) throw new Error(`E2E_BASE_URL must be unset or ${START_URL} in preview mode, got ${base}`);
  if (d1) {
    return [
      {
        cwd: pkg,
        timeout: 300_000,
        reuseExistingServer: false,
        stdout: "pipe" as const,
        env: process.env as Record<string, string>,
        command: `pnpm start:build && cp .dev.vars dist/server/.dev.vars && pnpm exec wrangler dev -c dist/server/wrangler.json --port 8788 --persist-to .wrangler/e2e --var BETTER_AUTH_URL:${START_URL} CRON_SECRET:${process.env.E2E_CRON_SECRET}`,
        url: `${START_URL}/cdn-cgi/local/explorer/api/local/workers`,
      },
    ];
  }
  // Without the override wrangler connects to the developer database named in wrangler.start.jsonc.
  const db = assertDisposableDb(process.env.DATABASE_URL);
  return [
    {
      cwd: pkg,
      timeout: 300_000,
      reuseExistingServer: false,
      stdout: "pipe" as const,
      env: { ...(process.env as Record<string, string>), CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: db },
      // Its own auth URL: otherwise a sign-in from the browser on this port is refused as INVALID_ORIGIN.
      command: `pnpm start:build && pnpm start:preview --var BETTER_AUTH_URL:${START_URL} CRON_SECRET:${process.env.E2E_CRON_SECRET}`,
      url: `${START_URL}/cdn-cgi/local/explorer/api/local/workers`,
    },
  ];
}

export default defineConfig({
  webServer: preview ? previewServers() : undefined,
  globalSetup: preview && !d1 ? path.join(pkg, "e2e/preview-db.ts") : undefined,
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
    baseURL: process.env.E2E_BASE_URL ?? (preview ? START_URL : "http://localhost:3001"),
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
    // Specs for what only the TanStack Worker does; they name their own address, so they run in preview mode only.
    ...(preview
      ? [{ name: "start", testMatch: /start\/.*\.spec\.ts/, dependencies: ["setup-admin", "setup-customer"], use: { storageState: auth("admin.json") } }]
      : []),
    {
      name: "customer",
      testMatch: /customer\/.*\.spec\.ts/,
      dependencies: ["setup-customer"],
      use: { storageState: auth("customer.json") },
    },
  ],
  outputDir: path.join(pkg, "e2e/test-results"),
});
