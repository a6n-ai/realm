// What makes a delivery "missed", shared by the Missed deliveries tab and the Orders list facet.
import { and, eq, gt, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { RUNNING_OR_DONE } from "@/lib/orders/status";
import { orderStatusIn } from "@/lib/orders/status-sql.d1";
import { orgScope, type Visible } from "@/lib/tenant/org-scope.d1";

/** Needs `deliveries` and `orders` in scope (joined, or `orders` from an outer query). */
export function missedWhere(today: string, visible: Visible): SQL {
  return and(
    eq(s.deliveries.status, "scheduled"),
    lt(s.deliveries.deliveryDate, today),
    or(isNull(s.deliveries.optimoCompletionStatus), ne(s.deliveries.optimoCompletionStatus, "success")),
    gt(s.deliveries.tiffinUnits, 0),
    isNull(s.deliveries.mergedIntoDeliveryId),
    // A cancelled plan's days are void; only these statuses can still owe past days.
    orderStatusIn(RUNNING_OR_DONE),
    sql`not exists (select 1 from deliveries compensation where compensation.complimentary_for_delivery_id = ${s.deliveries.id})`,
    orgScope(s.orders.organizationId, visible),
  )!;
}

/** Orders with at least one missed delivery; correlates on the outer `orders` row. */
export function hasMissedDeliveries(today: string): SQL {
  return sql`exists (select 1 from deliveries where ${and(eq(s.deliveries.orderId, s.orders.id), missedWhere(today, "all"))})`;
}

/** Public ids of one date's missed deliveries — the Dispatch Day ledger's Needs action for a past day. */
export async function missedPublicIdsOn(db: Db, date: string, today: string): Promise<Set<string>> {
  const rows = await db
    .select({ publicId: s.deliveries.publicId })
    .from(s.deliveries)
    .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId))
    .where(and(eq(s.deliveries.deliveryDate, date), missedWhere(today, "all")));
  return new Set(rows.map((r) => r.publicId));
}
