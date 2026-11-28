import { and, eq, ne } from "drizzle-orm";
import { cache } from "react";
import { db } from "@/db/client";
import { orders, plans } from "@/db/schema";
import type { PlanType } from "@/db/schema/enums";

/** Templates in which the customer has an order that is not cancelled (pending, unpaid and waitlisted count). */
export const customerModes = cache(async (userId: bigint): Promise<PlanType[]> => {
  const rows = await db
    .selectDistinct({ planType: plans.planType })
    .from(orders)
    .innerJoin(plans, eq(orders.planId, plans.id))
    .where(and(eq(orders.userId, userId), ne(orders.status, "cancelled")));
  return rows.map((r) => r.planType);
});
