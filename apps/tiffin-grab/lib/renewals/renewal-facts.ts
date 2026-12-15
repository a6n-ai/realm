// Every plan's renewal facts, from a few flat queries with the rules worked out in JS: composed as correlated SQL they
// grew to 100 KB-1 MB statements that took seconds to plan and swapped the database.
// Keep these rules in step with lib/orders/queries.ts.
import { and, eq, inArray, isNotNull, ne, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db/client";
import { deliveries, inquiries, orders, payments, plans, users } from "@/db/schema";
import type { TrackStatus } from "@/lib/renewals/status";
import { computePlanFacts, renewalOf, visibleTo, type BasePlanFact, type PlanFact } from "./renewal-facts.pure";

export { renewalOf, visibleTo, type PlanFact };

type Base = BasePlanFact<bigint>;

/**
 * Facts for every plan, or only for `forOrders` and their customers' other plans (all a plan's rules need).
 * Later plans are looked up across organizations, as the SQL rule does.
 */
export async function loadPlanFacts(forOrders?: readonly string[]): Promise<PlanFact[]> {
  let scope: SQL | undefined;
  let byOrder: (col: typeof deliveries.orderId | typeof payments.orderId | typeof inquiries.currentOrderId) => SQL | undefined = () => undefined;
  if (forOrders) {
    if (!forOrders.length) return [];
    // The customers are a subquery, so scoping costs no extra round trip.
    const owners = db.select({ userId: orders.userId }).from(orders).where(inArray(orders.publicId, [...forOrders]));
    scope = or(inArray(orders.publicId, [...forOrders]), inArray(orders.userId, owners));
    const ids = db.select({ id: orders.id }).from(orders).where(scope);
    byOrder = (col) => inArray(col, ids);
  }
  const [rows, lasts, paid, tracks] = await Promise.all([
    db
      .select({
        orderPublicId: orders.publicId,
        id: orders.id, userId: orders.userId, status: orders.status, startDate: orders.startDate, trialLength: orders.trialLength,
        createdAt: orders.createdAt, organizationId: orders.organizationId, currentOwner: orders.currentOwner,
        fullName: orders.fullName, deploymentId: orders.deploymentId, phone: users.phone, foodCategory: plans.foodCategory,
      })
      .from(orders)
      .innerJoin(plans, eq(plans.id, orders.planId))
      .leftJoin(users, eq(orders.userId, users.id))
      .where(scope),
    db
      .select({ orderId: deliveries.orderId, last: sql<string>`max(${deliveries.deliveryDate})` })
      .from(deliveries)
      .where(and(ne(deliveries.status, "cancelled"), byOrder(deliveries.orderId)))
      .groupBy(deliveries.orderId),
    db.selectDistinct({ orderId: payments.orderId }).from(payments).where(and(inArray(payments.status, ["paid", "simulated_paid"]), byOrder(payments.orderId))),
    db
      .select({
        orderId: inquiries.currentOrderId, id: inquiries.id, status: inquiries.renewalStatus, setAt: inquiries.renewalStatusSetAt,
        source: inquiries.renewalStatusSource, followUpAt: inquiries.renewalFollowUpAt, lostReason: inquiries.renewalLostReason,
      })
      .from(inquiries)
      .where(and(isNotNull(inquiries.currentOrderId), byOrder(inquiries.currentOrderId))),
  ]);
  const lastBy = new Map(lasts.map((l) => [String(l.orderId), l.last]));
  const paidBy = new Set(paid.map((p) => String(p.orderId)));
  const trackBy = new Map<string, (typeof tracks)[number]>();
  for (const t of tracks) {
    const k = String(t.orderId), cur = trackBy.get(k);
    if (!cur || t.id < cur.id) trackBy.set(k, t);
  }

  const base: Base[] = rows.map((o) => {
    const k = String(o.id), t = trackBy.get(k);
    return {
      id: o.id, orderPublicId: o.orderPublicId, userId: o.userId, status: o.status, startDate: o.startDate, trial: o.trialLength != null,
      createdAt: Number(o.createdAt), organizationId: o.organizationId, currentOwner: o.currentOwner,
      fullName: o.fullName, deploymentId: o.deploymentId, phone: o.phone, foodCategory: o.foodCategory,
      last: lastBy.get(k) ?? null, paid: paidBy.has(k),
      trackFollowUpAt: t?.followUpAt == null ? null : Number(t.followUpAt),
      trackLostReason: t?.lostReason ?? null,
      trackStaff: (t?.status as TrackStatus | null) ?? null, trackStaffSetAt: t?.setAt == null ? null : Number(t.setAt), trackStaffSource: t?.source ?? null,
    };
  });
  return computePlanFacts(base);
}

export async function ownerIdOf(publicId: string): Promise<bigint | null> {
  const [u] = await db.select({ id: users.id }).from(users).where(eq(users.publicId, publicId)).limit(1);
  return u?.id ?? null;
}
