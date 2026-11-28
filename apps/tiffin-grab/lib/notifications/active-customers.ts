import { RUNNING } from "@/lib/orders/status";
import { orderStatusIn } from "@/lib/orders/status-sql";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { orders, plans, users } from "@/db/schema";

/** Customers with a running plan (in one category, or any when omitted): the people who have meals to pick. */
export async function activeCustomers(foodCategory?: string) {
  const rows = await db
    .selectDistinct({ userId: users.id, name: users.name })
    .from(users)
    .innerJoin(orders, eq(orders.userId, users.id))
    .innerJoin(plans, eq(plans.id, orders.planId))
    .where(and(orderStatusIn(RUNNING), eq(users.status, "active"), foodCategory ? eq(plans.foodCategory, foodCategory) : undefined));
  return rows.map((r) => ({ userId: r.userId, name: r.name }));
}
