import { and, desc, eq, ne } from "drizzle-orm";
import { cache } from "@/lib/runtime/request-cache";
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

/** The food category of the customer's latest non-cancelled order on this template; the template's own key when none (built-in keys equal their templates). */
export async function customerFoodCategory(userId: bigint, mode: PlanType): Promise<string> {
  const [row] = await db
    .select({ foodCategory: plans.foodCategory })
    .from(orders)
    .innerJoin(plans, eq(orders.planId, plans.id))
    .where(and(eq(orders.userId, userId), ne(orders.status, "cancelled"), eq(plans.planType, mode)))
    .orderBy(desc(orders.createdAt))
    .limit(1);
  return row?.foodCategory ?? mode;
}
