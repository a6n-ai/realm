/**
 * Builds a disposable Postgres database for the `db` tests and Playwright: migrations,
 * catalog seed, brand organization and the e2e logins. Safe to run again.
 *
 *   DATABASE_URL=postgres://ci:ci@localhost:5499/tiffin_baseline pnpm test:db:setup        # for the db tests
 *   DATABASE_URL=postgres://ci:ci@localhost:5499/tiffin_baseline pnpm test:e2e:setup       # for Playwright
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { postgresOptions } from "@foundry/database";
import postgres from "postgres";
import { assertDisposableDb } from "../db/disposable-db";
import { testPaymentConfig, type TestPaymentConfig } from "../db/test-payment-config";

const root = fileURLToPath(new URL("..", import.meta.url));

async function main() {
  const url = assertDisposableDb(process.env.DATABASE_URL);
  const env = { ...process.env, DATABASE_URL: url, DIRECT_DATABASE_URL: url };
  const run = (...args: string[]) => execFileSync("pnpm", ["exec", ...args], { cwd: root, env, stdio: "inherit" });

  run("drizzle-kit", "migrate");
  const client = postgres(url, { ...postgresOptions, prepare: false, max: 1 });
  try {
    await client.unsafe(readFileSync(new URL("../db/seed.sql", import.meta.url), "utf8"));
  } finally {
    await client.end();
  }
  const setPaymentConfig = async (mode: "db" | "e2e") => {
    const config = postgres(url, { ...postgresOptions, prepare: false, max: 1 });
    try {
      const [row] = await config<{ pc: TestPaymentConfig | null }[]>`select payment_config as pc from app limit 1`;
      await config`update app set payment_config = ${config.json(testPaymentConfig(mode, row?.pc ?? null) as never)}`;
    } finally {
      await config.end();
    }
  };
  await setPaymentConfig("db"); // no rail yet: the plan seeded below is paid and active at once
  // Without a brand organization every page redirects to /locations, and the e2e admin joins it.
  run("tsx", "db/seed-brand-org.ts");
  run("tsx", "scripts/reseed-e2e-users.ts");
  if (process.argv.includes("--e2e")) {
    run("tsx", "scripts/seed-e2e-menu.ts");
    run("tsx", "--require", "./scripts/stub-server-only.cjs", "scripts/seed-e2e-plan.ts");
    run("tsx", "--require", "./scripts/stub-server-only.cjs", "scripts/seed-e2e-addon.ts");
    await setPaymentConfig("e2e");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
