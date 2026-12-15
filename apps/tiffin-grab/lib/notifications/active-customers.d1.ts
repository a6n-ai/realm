import { and, eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { RUNNING } from "@/lib/orders/status";
import { orderStatusIn } from "@/lib/orders/status-sql.d1";

/** Customers with a running plan (in one category, or any when omitted): the people who have meals to pick. */
export async function activeCustomers(db: Db, foodCategory?: string) {
  const rows = await db
    .selectDistinct({ userId: s.users.id, name: s.users.name })
    .from(s.users)
    .innerJoin(s.orders, eq(s.orders.userId, s.users.id))
    .innerJoin(s.plans, eq(s.plans.id, s.orders.planId))
    .where(and(orderStatusIn(RUNNING), eq(s.users.status, "active"), foodCategory ? eq(s.plans.foodCategory, foodCategory) : undefined));
  return rows.map((r) => ({ userId: r.userId, name: r.name }));
}
