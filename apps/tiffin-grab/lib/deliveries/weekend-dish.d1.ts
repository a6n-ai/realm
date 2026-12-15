import { and, eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";

/** True when the meal size holds a category flagged as a weekend dish; only those can be eaten on Sat/Sun. */
export async function mealSizeServesWeekends(db: Db, mealSizeId: string): Promise<boolean> {
  const [row] = await db.select({ id: s.mealSizeItems.id }).from(s.mealSizeItems)
    .innerJoin(s.dishCategories, eq(s.dishCategories.key, s.mealSizeItems.category))
    .where(and(eq(s.mealSizeItems.mealSizeId, mealSizeId), eq(s.dishCategories.weekend, true))).limit(1);
  return row != null;
}

/** The meal size's allowed days (Catalog → Meal sizes); null when it has none, i.e. every day. */
export async function mealSizeAllowedDays(db: Db, mealSizeId: string): Promise<DayOfWeek[] | null> {
  const [row] = await db.select({ days: s.mealSizes.allowedDays }).from(s.mealSizes).where(eq(s.mealSizes.id, mealSizeId)).limit(1);
  return row?.days?.length ? (row.days as DayOfWeek[]) : null;
}
