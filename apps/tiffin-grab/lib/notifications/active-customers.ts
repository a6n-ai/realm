import { RUNNING } from "@/lib/orders/status";
import { orderStatusIn } from "@/lib/orders/status-sql";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { orders, plans, users } from "@/db/schema";
import type { PlanType } from "@/db/schema/enums";

/** Customers with a running plan (in one category, or any when omitted): the people who have meals to pick. */
export async function activeCustomers(planType?: PlanType) {
  const rows = await db
    .selectDistinct({ userId: users.id, name: users.name })
    .from(users)
    .innerJoin(orders, eq(orders.userId, users.id))
    .innerJoin(plans, eq(plans.id, orders.planId))
    .where(and(orderStatusIn(RUNNING), eq(users.status, "active"), planType ? eq(plans.planType, planType) : undefined));
  return rows.map((r) => ({ userId: r.userId, name: r.name }));
}
