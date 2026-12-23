import { and, asc, eq, inArray, isNotNull, ne, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { TrackStatus } from "@/lib/renewals/status";
import { computePlanFacts, renewalOf, visibleTo, type BasePlanFact, type PlanFact as GenericPlanFact } from "./renewal-facts.pure";

export type PlanFact = GenericPlanFact<string>;
export { renewalOf, visibleTo };

/**
 * Facts for every plan, or only for `forOrders` and their customers' other plans (all a plan's rules need).
 * Later plans are looked up across organizations, as the SQL rule does.
 */
export async function loadPlanFacts(db: Db, forOrders?: readonly string[]): Promise<PlanFact[]> {
  let scope: SQL | undefined;
  let byOrder: (col: typeof s.deliveries.orderId | typeof s.payments.orderId | typeof s.inquiries.currentOrderId) => SQL | undefined = () => undefined;
  if (forOrders) {
    if (!forOrders.length) return [];
    const forOrdersJson = JSON.stringify([...forOrders]);
    const inForOrders = sql`${s.orders.id} in (select value from json_each(${forOrdersJson}))`;
    const owners = db.select({ userId: s.orders.userId }).from(s.orders).where(and(inForOrders, isNotNull(s.orders.userId)));
    scope = or(inForOrders, inArray(s.orders.userId, owners));
    const ids = db.select({ id: s.orders.id }).from(s.orders).where(scope);
    byOrder = (col) => inArray(col, ids);
  }
  const [rows, lasts, paid, tracks] = await Promise.all([
    db
      .select({
        orderPublicId: s.orders.id,
        id: s.orders.id,
        userId: s.orders.userId,
        status: s.orders.status,
        startDate: s.orders.startDate,
        trialLength: s.orders.trialLength,
        createdAt: s.orders.createdAt,
        organizationId: s.orders.organizationId,
        currentOwner: s.orders.currentOwner,
        fullName: s.orders.fullName,
        deploymentId: s.orders.deploymentId,
        phone: s.users.phone,
        foodCategory: s.plans.foodCategory,
      })
      .from(s.orders)
      .innerJoin(s.plans, eq(s.plans.id, s.orders.planId))
      .leftJoin(s.users, eq(s.orders.userId, s.users.id))
      .where(scope),
    // One index probe per order; grouping all deliveries reads every row. `orders.id` is literal: an interpolated column loses its table name in a single-table select.
    db
      .select({ orderId: s.orders.id, last: sql<string | null>`(select max(d.delivery_date) from deliveries d where d.order_id = orders.id and d.status <> 'cancelled')` })
      .from(s.orders)
      .where(scope),
    db
      .selectDistinct({ orderId: s.payments.orderId })
      .from(s.payments)
      .where(and(inArray(s.payments.status, ["paid", "simulated_paid"]), byOrder(s.payments.orderId))),
    db
      .select({
        orderId: s.inquiries.currentOrderId,
        id: s.inquiries.id,
        status: s.inquiries.renewalStatus,
        setAt: s.inquiries.renewalStatusSetAt,
        source: s.inquiries.renewalStatusSource,
        followUpAt: s.inquiries.renewalFollowUpAt,
        lostReason: s.inquiries.renewalLostReason,
      })
      .from(s.inquiries)
      .where(and(isNotNull(s.inquiries.currentOrderId), byOrder(s.inquiries.currentOrderId)))
      .orderBy(asc(s.inquiries.createdAt), sql`${s.inquiries}.rowid asc`),
  ]);

  const lastBy = new Map(lasts.map((l) => [l.orderId, l.last]));
  const paidBy = new Set(paid.map((p) => p.orderId));
  const trackBy = new Map<string, (typeof tracks)[number]>();
  for (const t of tracks) {
    if (t.orderId != null && !trackBy.has(t.orderId)) trackBy.set(t.orderId, t);
  }

  const base: BasePlanFact<string>[] = rows.map((o) => {
    const t = trackBy.get(o.id);
    return {
      id: o.id,
      orderPublicId: o.orderPublicId,
      userId: o.userId,
      status: o.status,
      startDate: o.startDate,
      trial: o.trialLength != null,
      createdAt: Number(o.createdAt),
      organizationId: o.organizationId,
      currentOwner: o.currentOwner,
      fullName: o.fullName,
      deploymentId: o.deploymentId,
      phone: o.phone,
      foodCategory: o.foodCategory,
      last: lastBy.get(o.id) ?? null,
      paid: paidBy.has(o.id),
      trackFollowUpAt: t?.followUpAt == null ? null : Number(t.followUpAt),
      trackLostReason: t?.lostReason ?? null,
      trackStaff: (t?.status as TrackStatus | null) ?? null,
      trackStaffSetAt: t?.setAt == null ? null : Number(t.setAt),
      trackStaffSource: t?.source ?? null,
    };
  });
  return computePlanFacts(base);
}

export async function ownerIdOf(db: Db, publicId: string): Promise<string | null> {
  const [u] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.id, publicId)).limit(1);
  return u?.id ?? null;
}
