import { and, desc, eq, ne, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { PlanType } from "@/db/schema/enums";

/** Templates in which the customer has an order that is not cancelled (pending, unpaid and waitlisted count). */
export async function customerModesD1(db: Db, userId: string): Promise<PlanType[]> {
  const rows = await db
    .selectDistinct({ planType: s.plans.planType })
    .from(s.orders)
    .innerJoin(s.plans, eq(s.orders.planId, s.plans.id))
    .where(and(eq(s.orders.userId, userId), ne(s.orders.status, "cancelled")));
  return rows.map((r) => r.planType as PlanType);
}

/** The food category of the customer's latest non-cancelled order on this template; the template's own key when none. A weekly section (Bowls) counts only when they have nothing else. */
export async function customerFoodCategoryD1(db: Db, userId: string, mode: PlanType): Promise<string> {
  const [row] = await db
    .select({ foodCategory: s.plans.foodCategory })
    .from(s.orders)
    .innerJoin(s.plans, eq(s.orders.planId, s.plans.id))
    .leftJoin(s.foodCategories, eq(s.foodCategories.key, s.plans.foodCategory))
    .where(and(eq(s.orders.userId, userId), ne(s.orders.status, "cancelled"), eq(s.plans.planType, mode)))
    .orderBy(sql`${s.foodCategories.mealStyle} is not null`, desc(s.orders.createdAt))
    .limit(1);
  return row?.foodCategory ?? mode;
}
