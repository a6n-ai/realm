import { and, countDistinct, eq, inArray, lt, sql, sum } from "drizzle-orm";
import { db } from "@/db/client";
import { deliveries, orders } from "@/db/schema";

import type { KitchenCounts } from "./kitchen-counts.pure";

export { roundedCount, type KitchenCounts } from "./kitchen-counts.pure";

/** Tiffins already delivered and households that have had a plan, for the About page. Null when the database
 *  is out of reach (the CI build has none): the page then leaves the figures out rather than guess them. */
export async function loadKitchenCounts(): Promise<KitchenCounts | null> {
  try {
    const [[d], [o]] = await Promise.all([
      // Day plans only: a meal plan delivers meals, which this figure does not count.
      db.select({ tiffins: sum(deliveries.tiffinUnits) }).from(deliveries).innerJoin(orders, eq(orders.id, deliveries.orderId))
        .where(and(eq(deliveries.status, "scheduled"), eq(orders.ordering, "days"), lt(deliveries.deliveryDate, sql`current_date`))),
      db.select({ households: countDistinct(orders.userId) }).from(orders).where(inArray(orders.status, ["active", "paused", "completed"])),
    ]);
    return { tiffins: Number(d?.tiffins ?? 0), households: Number(o?.households ?? 0) };
  } catch {
    return null;
  }
}
