import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { dishes, mealSizeItems } from "@/db/schema";

/**
 * The dish ids on a plan. Single source of truth for "what may this plan be
 * served", shared by setSelection (input validation), buildMealsGrid (option
 * filtering) and resolveDeliveryMeal (per-category filtering) so the three
 * can never disagree.
 */
export async function dishIdsForPlan(planId: bigint): Promise<Set<bigint>> {
  const rows = await db.select({ id: dishes.id }).from(dishes).where(eq(dishes.planId, planId));
  return new Set(rows.map((r) => r.id));
}

/**
 * A dish belongs to exactly one plan, so "exclusive to this plan" is every
 * dish on it — same set as dishIdsForPlan. Kept as a separate export (rather
 * than inlining dishIdsForPlan at each call site) because callers name it for
 * the "exclusive_to_plan" meal-rule concept, not because the sets can differ.
 */
export const exclusiveDishIdsForPlan = dishIdsForPlan;

/**
 * Dish ids a MEAL SIZE may serve: the union over every plan its item rows target, not just the order's plan
 * (a non-veg thali can carry a veg sabzi row). This is the food-safety filter.
 */
export async function allowedDishIdsForMealSize(
  mealSizeId: bigint,
  // A caller that also needs a plan's dishes passes a memoised lookup, so each plan is read once.
  dishIdsFor: (planId: bigint) => Promise<Set<bigint>> = dishIdsForPlan,
): Promise<Set<bigint>> {
  const rows = await db.selectDistinct({ planId: mealSizeItems.planId }).from(mealSizeItems).where(eq(mealSizeItems.mealSizeId, mealSizeId));
  const sets = await Promise.all(rows.map((r) => dishIdsFor(r.planId)));
  const out = new Set<bigint>();
  for (const s of sets) for (const id of s) out.add(id);
  return out;
}
