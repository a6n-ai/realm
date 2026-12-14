import { sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";

/** relay_outbox dedupe keys that start with `prefix` (the engine appends `:<channel>`), without that suffix. Compared by substr, so `_` and `%` in an id are plain characters. */
export async function sentKeysWithPrefix(db: Db, prefix: string): Promise<Set<string>> {
  const rows = await db.all<{ key: string }>(sql`select idempotency_key as key from relay_outbox where substr(idempotency_key, 1, ${prefix.length}) = ${prefix}`);
  return new Set(rows.map((r) => r.key.replace(/:email$/, "")));
}
