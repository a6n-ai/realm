import type { Db } from "@/db/d1/client";

export type Stmt = { toSQL(): { sql: string; params: unknown[] } } | { sql: string; params: unknown[] };
type D1Like = { prepare(q: string): { bind(...v: unknown[]): unknown }; batch(s: unknown[]): Promise<unknown> };

const sqlOf = (q: Stmt) => ("toSQL" in q ? q.toSQL() : q);
const isOverflow = (e: unknown) =>
  /overflow/i.test(String((e as Error)?.message ?? e)) || /overflow/i.test(String((e as { cause?: { message?: string } })?.cause?.message ?? ""));

/** A batch statement that aborts the whole batch when `cond` (SQL with `?` params) is false: SQLite raises "integer overflow" for abs(min int). */
export const guard = (cond: string, params: unknown[] = []): Stmt => ({
  sql: `SELECT CASE WHEN ${cond} THEN 1 ELSE abs(-9223372036854775808) END`,
  params,
});

/** One atomic D1 batch. A tripped guard rolls everything back and throws `onGuard()`. */
export async function commit(db: Db, stmts: Stmt[], onGuard: () => Error): Promise<void> {
  if (!stmts.length) return;
  const d1 = (db as unknown as { $client: D1Like }).$client;
  try {
    await d1.batch(stmts.map(sqlOf).map((q) => d1.prepare(q.sql).bind(...q.params)));
  } catch (e) {
    if (isOverflow(e)) throw onGuard();
    throw e;
  }
}

/** D1 binds at most 100 params per statement; stay under it for IN lists. */
export const chunks = <T>(xs: readonly T[], n = 90): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, (i + 1) * n));

/** Optional audit trail, written after the batch (the PG services audited the entity-service paths only). */
export type AuditHook = (e: { entity: string; entityPublicId: string; operation: "create" | "update" | "delete"; changes: Record<string, unknown> }) => Promise<void>;
