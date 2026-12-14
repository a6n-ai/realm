import { sql } from "drizzle-orm";
import { ValidationError } from "@foundry/commons";
import { makePublicId } from "@foundry/database";
import type { Db } from "@/db/d1/client";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { coveredDates } from "@/lib/deliveries/schedule/coverage";
import { withOrderLock } from "@/lib/orders/order-lock.d1";

const newActivityId = makePublicId("oac");

type Row = { id: string; order_id: string; status: string; cutoff_at: number; makeup_for_delivery_id: string | null; covers_dates: string | null; delivery_date: string };
type D1Like = { prepare(q: string): { bind(...v: unknown[]): unknown }; batch(s: unknown[]): Promise<{ results: unknown[]; meta: { changes: number } }[]> };

/**
 * Skips one scheduled delivery. The status flip is guarded on still being scheduled, and the activity note rides in the same atomic
 * batch gated on that flip (`changes()`), so the log can never say "skipped" for a row another writer changed first.
 * Returns the dates this delivery covered, which the caller turns into make-ups.
 */
export async function skipDelivery(db: Db, deliveryId: string, actorId: string | null, opts: { bypassCutoffLock?: boolean } = {}, now = Date.now()): Promise<{ missedDates: string[]; routeSyncedAt: number | null }> {
  const [pre] = await db.all<{ order_id: string }>(sql`SELECT order_id FROM deliveries WHERE id = ${deliveryId}`);
  if (!pre) throw new ValidationError("Delivery not found");
  return withOrderLock(pre.order_id, async () => {
    const [row] = await db.all<Row & { route_synced_at: number | null }>(sql`SELECT id, order_id, status, cutoff_at, makeup_for_delivery_id, covers_dates, delivery_date, route_synced_at FROM deliveries WHERE id = ${deliveryId}`);
    if (!row) throw new ValidationError("Delivery not found");
    if (row.makeup_for_delivery_id !== null) throw new ValidationError("A make-up delivery cannot be skipped or paused");
    if (!opts.bypassCutoffLock && isCutoffPassed(row.cutoff_at, now)) throw new ValidationError("This delivery is locked — its cutoff has passed");
    if (row.status !== "scheduled") throw new ValidationError(`Cannot skip a ${row.status} delivery`);
    const missed = coveredDates({ deliveryDate: row.delivery_date, coversDates: row.covers_dates ? JSON.parse(row.covers_dates) : null });
    const d1 = (db as unknown as { $client: D1Like }).$client;
    const [flip] = await d1.batch([
      d1.prepare(`UPDATE deliveries SET status = 'skipped' WHERE id = ?1 AND status = 'scheduled'`).bind(deliveryId),
      d1.prepare(`INSERT INTO order_activities (id, created_at, order_id, delivery_id, type, note, created_by) SELECT ?2, ?3, ?4, ?1, 'skipped', ?5, ?6 WHERE changes() > 0`).bind(deliveryId, newActivityId(), now, row.order_id, row.covers_dates ? `Missed days: ${missed.join(", ")}` : null, actorId),
    ]);
    if (flip!.meta.changes === 0) throw new ValidationError("Cannot skip a delivery that just changed");
    return { missedDates: missed, routeSyncedAt: row.route_synced_at };
  });
}
