import type { Db } from "@/db/d1/client";
import { withOrderLock } from "@/lib/orders/order-lock.d1";
import { Calendar } from "./calendar";
import type { SyncedStop } from "./deps";

/**
 * Cancels every open delivery of an order in one guarded commit and returns the stops to remove from OptimoRoute. The order's own status
 * change belongs to the caller (the cancel flow), which can add its statements to the same commit through `Calendar.also` instead.
 */
export async function cancelOrderDeliveries(db: Db, orderId: string, now = Date.now()): Promise<SyncedStop[]> {
  return withOrderLock(orderId, async (still) => {
    const cal = await Calendar.load(db, orderId, now);
    if (!cal) return [];
    const stops = cal.cancelDeliveries();
    await cal.commit(still);
    return stops;
  });
}
