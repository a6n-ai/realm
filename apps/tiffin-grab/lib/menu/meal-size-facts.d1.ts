import { and, eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";

export type MealSizeFacts = {
  planId: string;
  custom: boolean;
  allowedDays: DayOfWeek[] | null;
  servesWeekends: boolean;
};

/** Null for an unknown meal size. */
export async function mealSizeFacts(db: Db, id: string): Promise<MealSizeFacts | null> {
  const [size] = await db
    .select({ planId: s.mealSizes.planId, custom: s.mealSizes.custom, days: s.mealSizes.allowedDays })
    .from(s.mealSizes)
    .where(eq(s.mealSizes.id, id))
    .limit(1);
  if (!size) return null;
  const [weekend] = await db
    .select({ id: s.mealSizeItems.id })
    .from(s.mealSizeItems)
    .innerJoin(s.dishCategories, eq(s.dishCategories.key, s.mealSizeItems.category))
    .where(and(eq(s.mealSizeItems.mealSizeId, id), eq(s.dishCategories.weekend, true)))
    .limit(1);
  return {
    planId: size.planId,
    custom: size.custom,
    allowedDays: size.days?.length ? (size.days as DayOfWeek[]) : null,
    servesWeekends: weekend != null,
  };
}
