import { makePublicId } from "@foundry/database";
import { sql } from "drizzle-orm";
import { db } from "@/db/d1/client";

// The DB clock, not the caller's: lease holders' clocks differ.
const NOW_MS = sql`cast(unixepoch('subsec') * 1000 as integer)`;
const newId = makePublicId("run");

/** One statement: the caller's slow work (a Stripe call) never holds anything. True when this holder now owns the key. */
export async function acquireLease(key: string, holder: string, ttlMs: number): Promise<boolean> {
  const rows = await db.all(sql`
    INSERT INTO runtime_leases (id, key, holder, expires_at, updated_at)
    VALUES (${newId()}, ${key}, ${holder}, ${NOW_MS} + ${ttlMs}, ${NOW_MS})
    ON CONFLICT (key) DO UPDATE
      SET holder = excluded.holder, expires_at = excluded.expires_at, updated_at = excluded.updated_at
      WHERE runtime_leases.expires_at IS NULL OR runtime_leases.expires_at < ${NOW_MS}
    RETURNING key`);
  return rows.length > 0;
}

export async function releaseLease(key: string, holder: string): Promise<void> {
  await db.run(sql`
    UPDATE runtime_leases SET holder = NULL, expires_at = NULL, updated_at = ${NOW_MS}
    WHERE key = ${key} AND holder = ${holder}`);
}

export async function renewLease(key: string, holder: string, ttlMs: number): Promise<boolean> {
  const rows = await db.all(sql`
    UPDATE runtime_leases SET expires_at = ${NOW_MS} + ${ttlMs}, updated_at = ${NOW_MS}
    WHERE key = ${key} AND holder = ${holder} AND expires_at >= ${NOW_MS}
    RETURNING key`);
  return rows.length > 0;
}

export async function readLeaseValue(key: string): Promise<string | null> {
  const rows = await db.all<{ value: string | null }>(sql`SELECT value FROM runtime_leases WHERE key = ${key}`);
  return rows[0]?.value ?? null;
}

/** Writing a value never touches the lease columns, so a value row can share a key with a lease. */
export async function writeLeaseValue(key: string, value: string | null): Promise<void> {
  await db.run(sql`
    INSERT INTO runtime_leases (id, key, value, updated_at) VALUES (${newId()}, ${key}, ${value}, ${NOW_MS})
    ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`);
}
