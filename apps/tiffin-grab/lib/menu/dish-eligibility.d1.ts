import { eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";

/**
 * The dish ids on a plan. Single source of truth for "what may this plan be
 * served", shared by selection validation, options filtering and meal resolution.
 */
export async function dishIdsForPlan(db: Db, planId: string): Promise<Set<string>> {
  const rows = await db.select({ id: s.dishes.id }).from(s.dishes).where(eq(s.dishes.planId, planId));
  return new Set(rows.map((r) => r.id));
}

export const exclusiveDishIdsForPlan = dishIdsForPlan;

/**
 * Dish ids a MEAL SIZE may serve: the union over every plan its item rows target, not just the order's plan
 * (a non-veg thali can carry a veg sabzi row). This is the food-safety filter.
 */
export async function allowedDishIdsForMealSize(
  db: Db,
  mealSizeId: string,
  dishIdsFor: (planId: string) => Promise<Set<string>> = (planId) => dishIdsForPlan(db, planId),
): Promise<Set<string>> {
  const rows = await db.selectDistinct({ planId: s.mealSizeItems.planId }).from(s.mealSizeItems).where(eq(s.mealSizeItems.mealSizeId, mealSizeId));
  const sets = await Promise.all(rows.map((r) => dishIdsFor(r.planId)));
  const out = new Set<string>();
  for (const set of sets) for (const id of set) out.add(id);
  return out;
}
