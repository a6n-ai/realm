/**
 * D1 has no row locks or interactive transactions. Writes that depend on what was read go through here:
 * read, plan the statements, then run them in one `batch` (a single transaction) whose `guard`s re-check
 * the reads. A guard that fails aborts the whole batch, and the caller reads again.
 */
import { sql, type SQL, type SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { ValidationError } from "@foundry/commons";
import { db } from "./client";

export type Write = BatchItem<"sqlite">;

/** Aborts the batch unless `condition` holds: SQLite raises "integer overflow" for abs() of the smallest integer. */
export const guard = (condition: SQL): Write =>
  // A select, not `db.run`: drizzle cannot batch a raw statement that has parameters on D1.
  db.select({ ok: sql`CASE WHEN ${condition} THEN 1 ELSE abs(-9223372036854775808) END` }).from(sql`(SELECT 1)`);

/** D1's reason sits on the cause chain under drizzle's "Failed query". */
function failedWith(err: unknown, text: string): boolean {
  for (let e = err; e instanceof Error; e = e.cause) if (e.message.includes(text)) return true;
  return false;
}

export const isGuardFailure = (err: unknown) => failedWith(err, "integer overflow");
export const isUniqueViolation = (err: unknown) => failedWith(err, "UNIQUE constraint failed");

export class Conflict extends Error {}

/** Runs the statements as one transaction. Throws `Conflict` when a guard failed. */
export async function atomic(writes: Write[]): Promise<void> {
  if (writes.length === 0) return;
  try {
    await db.batch(writes as [Write, ...Write[]]);
  } catch (err) {
    if (isGuardFailure(err)) throw new Conflict("The data changed while saving.", { cause: err });
    throw err;
  }
}

/** Re-runs `attempt` (which must read afresh) while its guards fail. */
export async function retryOnConflict<T>(attempt: () => Promise<T>, tries = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await attempt();
    } catch (err) {
      if (!(err instanceof Conflict)) throw err;
      if (i >= tries) throw new ValidationError("That changed while you were saving. Please try again.");
    }
  }
}

/** `column IN (...)` for any number of values: D1 caps bound parameters at 100, so the list travels as one. */
export const inList = (column: SQLWrapper, values: readonly string[]): SQL =>
  sql`${column} in (select value from json_each(${JSON.stringify(values)}))`;

/** For multi-row inserts, which bind every value of every row. */
export function chunk<T>(rows: readonly T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => rows.slice(i * size, (i + 1) * size));
}
