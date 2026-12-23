import { eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { appTodayIso } from "@/lib/dates/today";
import { clearLookOutOnEnd } from "@/lib/orders/look-out.d1";
import { withOrderLock } from "@/lib/orders/order-lock.d1";
import { Calendar } from "./calendar";
import type { CalendarDeps } from "./deps";

export type CompleteResult = {
  completed: boolean;
  /** The customer notice to enqueue (idempotent on `dedupeKey`) when the plan just closed. */
  notice: { recipientId: string; code: string; dedupeKey: string } | null;
};

/**
 * Done = no non-cancelled row dated today or later, and no held/paused original still lacking a make-up.
 * "No scheduled rows" is the wrong test: delivered rows stay `scheduled` forever.
 */
export async function maybeComplete(db: Db, orderId: string, deps: CalendarDeps, now = Date.now()): Promise<CompleteResult> {
  const no: CompleteResult = { completed: false, notice: null };
  const result = await withOrderLock(orderId, async (still) => {
    const cal = await Calendar.load(db, orderId, now);
    if (!cal || cal.order.status !== "active") return no;
    const today = appTodayIso((await deps.settings(cal.order)).timezone, now);
    const rows = [...cal.deliveries.values()];
    if (rows.some((r) => r.status !== "cancelled" && r.deliveryDate >= today)) return no;
    // Debt counts regardless of cutoff: a held row still owes its tiffin.
    const owed = rows.some((r) =>
      // A missed make-up row is spent, except one a holiday closed: its tiffin is still owed.
      (r.makeupForDeliveryId == null || r.holidayId != null)
      && (r.status === "paused" || r.status === "skipped")
      && r.mergedIntoDeliveryId == null
      && !cal.makeupChildOf(r.id)
      // A day a holiday closed is settled by the days added for it; one still waiting for staff to place stays debt.
      && !rows.some((x) => x.holidayExtraForDeliveryId === r.id));
    if (owed) return no;
    cal.completePlan();
    await cal.commit(still);
    const o = cal.order;
    return { completed: true, notice: o.userId ? { recipientId: o.userId, code: o.deploymentId, dedupeKey: `order_completed:${o.id}` } : null } satisfies CompleteResult;
  });
  if (result.completed) await clearLookOutOnEnd(db, orderId, "plan over");
  return result;
}

/** Nightly sweep: closes every active order whose plan is over. Nothing else flips an order to completed. */
export async function completeFinishedOrders(db: Db, deps: CalendarDeps, now = Date.now()): Promise<{ checked: number; completed: number; notices: NonNullable<CompleteResult["notice"]>[] }> {
  const active = await db.select({ id: s.orders.id }).from(s.orders).where(eq(s.orders.status, "active"));
  const notices: NonNullable<CompleteResult["notice"]>[] = [];
  let completed = 0;
  for (const o of active) {
    const r = await maybeComplete(db, o.id, deps, now);
    if (r.completed) { completed++; if (r.notice) notices.push(r.notice); }
  }
  return { checked: active.length, completed, notices };
}
