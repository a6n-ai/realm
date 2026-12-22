import { zonedDateIso } from "@foundry/commons";
import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { deliveredTiffinCount } from "@/lib/deliveries/tiffin-counts";
import { fromCents } from "@/lib/money";

export type UsageSummary = {
  tiffinsDelivered: number;
  subscriptionCount: number;
  plans: { name: string; orders: number }[];
  totalSpent: string;
  totalSaved: string;
};

async function tiffinsDelivered(db: Db, userId: string, from: number, to: number, timezone: string): Promise<number> {
  const fromIso = zonedDateIso(from, timezone);
  const toIso = zonedDateIso(to, timezone);
  const rows = await db
    .select({
      status: s.deliveries.status,
      cutoffAt: s.deliveries.cutoffAt,
      makeupForDeliveryId: s.deliveries.makeupForDeliveryId,
      pooledAt: s.deliveries.pooledAt,
      tiffinUnits: s.deliveries.tiffinUnits,
      optimoCompletionStatus: s.deliveries.optimoCompletionStatus,
    })
    .from(s.deliveries)
    // Filtering by the customer's order ids starts the read from their own orders; `orders.user_id` after a join walks every customer's deliveries.
    .where(and(inArray(s.deliveries.orderId, db.select({ id: s.orders.id }).from(s.orders).where(eq(s.orders.userId, userId))), eq(s.deliveries.status, "scheduled"), gte(s.deliveries.deliveryDate, fromIso), lte(s.deliveries.deliveryDate, toIso)));
  return deliveredTiffinCount(rows.map((r) => ({ ...r, makeupForDeliveryId: null })));
}

async function subscriptionsAndPlans(
  db: Db,
  userId: string,
  from: number,
  to: number,
): Promise<{ subscriptionCount: number; plans: { name: string; orders: number }[] }> {
  const rows = await db
    .select({ planName: s.plans.name })
    .from(s.orders)
    .innerJoin(s.plans, eq(s.orders.planId, s.plans.id))
    .where(and(eq(s.orders.userId, userId), gte(s.orders.createdAt, from), lte(s.orders.createdAt, to)));
  const byPlan = new Map<string, number>();
  for (const r of rows) byPlan.set(r.planName, (byPlan.get(r.planName) ?? 0) + 1);
  return {
    subscriptionCount: rows.length,
    plans: [...byPlan.entries()].map(([name, count]) => ({ name, orders: count })).sort((a, b) => b.orders - a.orders),
  };
}

async function spendAndSavings(db: Db, userId: string, from: number, to: number): Promise<{ spent: string; saved: string }> {
  // ledger_entries.amount is stored in integer cents (scale 2); aggregate in cents and convert once.
  const [row] = await db
    .select({
      spentCents: sql<number>`cast(coalesce(sum(case when ${s.ledgerEntries.type} = 'payment' then ${s.ledgerEntries.amount} else 0 end), 0) - coalesce(sum(case when ${s.ledgerEntries.type} = 'refund' then ${s.ledgerEntries.amount} else 0 end), 0) as integer)`,
      discountedCents: sql<number>`cast(coalesce(sum(case when ${s.ledgerEntries.type} = 'discount' then ${s.ledgerEntries.amount} else 0 end), 0) as integer)`,
    })
    .from(s.ledgerEntries)
    .where(and(eq(s.ledgerEntries.userId, userId), gte(s.ledgerEntries.createdAt, from), lte(s.ledgerEntries.createdAt, to)));
  return {
    spent: fromCents(Number(row?.spentCents ?? 0)),
    saved: fromCents(Number(row?.discountedCents ?? 0)),
  };
}

/** Usage summary for one customer (`userId`) across `[from, to]` epoch ms in `timezone`. */
export async function getCustomerUsage(db: Db, userId: string, from: number, to: number, timezone: string): Promise<UsageSummary> {
  const [delivered, subs, money] = await Promise.all([
    tiffinsDelivered(db, userId, from, to, timezone),
    subscriptionsAndPlans(db, userId, from, to),
    spendAndSavings(db, userId, from, to),
  ]);
  return {
    tiffinsDelivered: delivered,
    subscriptionCount: subs.subscriptionCount,
    plans: subs.plans,
    totalSpent: money.spent,
    totalSaved: money.saved,
  };
}
