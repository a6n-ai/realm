import { addDaysIso } from "@foundry/commons/util/dates";
import { and, asc, eq, gte, isNull, lte, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { coveredDates } from "@/lib/deliveries/schedule/coverage";

export type Trip = typeof s.deliveries.$inferSelect;

/**
 * Eating date -> the scheduled trip that carries it, for eating dates in [from, until]. A trip's
 * covered days can sit either side of its own delivery date (Wed [Mon..Thu] after a merge), so the
 * trip window is padded. Merged-source rows are excluded: their tiffins live on the merge target.
 */
export async function carryingTrips(db: Db, orderId: string, from: string, until: string): Promise<Map<string, Trip>> {
  const rows = await db
    .select()
    .from(s.deliveries)
    .where(
      and(
        eq(s.deliveries.orderId, orderId),
        eq(s.deliveries.status, "scheduled"),
        isNull(s.deliveries.mergedIntoDeliveryId),
        gte(s.deliveries.deliveryDate, addDaysIso(from, -7)),
        lte(s.deliveries.deliveryDate, addDaysIso(until, 7)),
      ),
    )
    .orderBy(asc(s.deliveries.deliveryDate), sql`${s.deliveries}.rowid`);
  const out = new Map<string, Trip>();
  for (const trip of rows) {
    for (const date of coveredDates(trip)) {
      if (date >= from && date <= until && !out.has(date)) out.set(date, trip);
    }
  }
  return out;
}
