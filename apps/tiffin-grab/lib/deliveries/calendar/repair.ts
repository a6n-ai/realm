import { sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import type { CalendarDeps } from "./deps";
import { materializeDeliveries } from "./materialize";
import { applyHolidaysToOrder } from "./holiday-apply";

export type RepairResult = { repaired: string[]; failed: { orderId: string; error: string }[] };

/**
 * Repair sweep for the gap createOrder and startPaidOrder leave on a crash: the order committed active, but the worker died before its
 * delivery rows were written. Finds active orders with no delivery row, and runs the same idempotent steps checkout runs (rows, then
 * holiday placement). `graceMs` keeps it off an order whose checkout is still inside its lease. A plan that has already ended is left
 * alone: laying out past days would book deliveries nobody can make.
 */
export async function repairMissingSchedules(
  db: Db,
  deps: CalendarDeps,
  opts: { now?: number; graceMs?: number; limit?: number; log?: (msg: string, err?: unknown) => void } = {},
): Promise<RepairResult> {
  const now = opts.now ?? Date.now();
  const cutoff = now - (opts.graceMs ?? 5 * 60_000);
  const today = new Date(now).toISOString().slice(0, 10);
  const found = await db.all<{ id: string }>(sql`
    SELECT o.id FROM orders o
    WHERE o.status = 'active' AND o.updated_at <= ${cutoff}
      AND date(o.start_date, '+' || (o.duration_weeks * 7) || ' days') >= ${today}
      AND NOT EXISTS (SELECT 1 FROM deliveries d WHERE d.order_id = o.id)
    ORDER BY o.updated_at LIMIT ${opts.limit ?? 50}`);
  const out: RepairResult = { repaired: [], failed: [] };
  for (const { id } of found) {
    try {
      await materializeDeliveries(db, id, deps, now);
      await applyHolidaysToOrder(db, id, deps, null, now);
      out.repaired.push(id);
    } catch (e) {
      opts.log?.(`repair: order ${id} not scheduled`, e);
      out.failed.push({ orderId: id, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return out;
}
