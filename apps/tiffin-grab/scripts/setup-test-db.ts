/**
 * Builds a disposable Postgres database for the `db` tests and Playwright: migrations,
 * catalog seed, brand organization and the e2e logins. Safe to run again.
 *
 *   DATABASE_URL=postgres://ci:ci@localhost:5499/tiffin_baseline pnpm test:db:setup
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { postgresOptions } from "@foundry/database";
import postgres from "postgres";
import { assertDisposableDb } from "../db/disposable-db";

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
  // seed.sql turns Cash on; createOrder then demands a payment method, but the tests (and the e2e new-order
  // flow) assume no rail is configured so orders take the simulated path.
  const reset = postgres(url, { ...postgresOptions, prepare: false, max: 1 });
  try {
    await reset`update app set payment_config = null`;
  } finally {
    await reset.end();
  }
  // Without a brand organization every page redirects to /locations, and the e2e admin joins it.
  run("tsx", "db/seed-brand-org.ts");
  run("tsx", "scripts/reseed-e2e-users.ts");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
