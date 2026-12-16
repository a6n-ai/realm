import { and, countDistinct, eq, inArray, lt, sum } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { KitchenCounts } from "./kitchen-counts.pure";

/** Tiffins already delivered and households that have had a plan, for the About page. Null when the database is out of reach. */
export async function loadKitchenCountsD1(db: Db, now = Date.now()): Promise<KitchenCounts | null> {
  const today = new Date(now).toISOString().slice(0, 10);
  try {
    const [[d], [o]] = await Promise.all([
      // Day plans only: a meal plan delivers meals, which this figure does not count.
      db.select({ tiffins: sum(s.deliveries.tiffinUnits) }).from(s.deliveries).innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId))
        .where(and(eq(s.deliveries.status, "scheduled"), eq(s.orders.ordering, "days"), lt(s.deliveries.deliveryDate, today))),
      db.select({ households: countDistinct(s.orders.userId) }).from(s.orders).where(inArray(s.orders.status, ["active", "paused", "completed"])),
    ]);
    return { tiffins: Number(d?.tiffins ?? 0), households: Number(o?.households ?? 0) };
  } catch {
    return null;
  }
}
