import { postgresOptions } from "@foundry/database";
import { databaseUrl } from "./lib/runtime/env";
// Before the whole run: clear the wallet tables that reference `users`. Each
// live-DB suite's `delete users where is_system<>true` assumes no user-FK rows
// survive, but a crashed prior run can leave a stray wallet_ledger row that then
// poisons every subsequent run's user-delete. Clearing once here at the shared
// boundary keeps the DB FK-clean without touching every suite's reset().
export async function setup() {
  const dbUrl = (process.env.DATABASE_URL ??= databaseUrl());
  // PROD SAFETY, load-bearing: the TRUNCATE below runs before any test file, so without this guard a run pointed at a
  // remote DATABASE_URL wipes wallet_ledger (customer coin balances) and event_payout there.
  if (!isLocalDb(dbUrl)) {
    throw new Error(
      `Refusing to run the test suite against ${dbUrl.replace(/:\/\/[^@]*@/, "://***@")}: ` +
        `global setup truncates wallet_ledger and event_payout, which is destructive ` +
        `anywhere but a local database.`,
    );
  }
  // Dedicated one-shot client, closed immediately — importing @/db/client here
  // would open its long-lived pool in the main process and hang vitest's exit.
  const postgres = (await import("postgres")).default;
  const client = postgres(dbUrl, { ...postgresOptions, prepare: false, max: 1 });
  try {
    await client`TRUNCATE wallet_ledger, event_payout`;
    // Customer-group rows left by an aborted run block every suite's user delete.
    await client`UPDATE coupons SET customer_group_id = NULL WHERE customer_group_id IS NOT NULL`;
    await client`DELETE FROM customer_group_actions`;
    await client`DELETE FROM coin_grant_group_members`;
    await client`DELETE FROM coin_grant_groups`;
  } catch (err) {
    // Unit-only worktrees / cold laptops may not have the local DB yet.
    // Live-DB suites will fail on their own connection; pure UI tests can proceed.
    console.warn(
      "[vitest] local wallet truncate skipped (non-fatal):",
      err instanceof Error ? err.message : err,
    );
  } finally {
    await client.end();
  }
}

// Live-DB suites blanket-delete and truncate shared tables, so restore them from db/seed.sql after the run.
// Best-effort: a failure must not fail the run.
//
// PROD SAFETY: runs ONLY against a local DB; isLocalDb() short-circuits for anything else.

import { isLocalDb } from "./db/is-local-db";

export async function teardown() {
  const dbUrl = databaseUrl();
  if (!isLocalDb(dbUrl)) return;

  const postgres = (await import("postgres")).default;
  const client = postgres(dbUrl, { ...postgresOptions, prepare: false, max: 1 });
  try {
    const { readFileSync } = await import("node:fs");
    const { fileURLToPath } = await import("node:url");
    const sqlPath = fileURLToPath(new URL("./db/seed.sql", import.meta.url));
    await client.unsafe(readFileSync(sqlPath, "utf8"));
  } catch (err) {
    console.warn("[vitest] local reseed after tests failed (non-fatal):", err instanceof Error ? err.message : err);
  } finally {
    await client.end();
  }
}
