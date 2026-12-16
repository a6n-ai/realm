import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { dishes, plans } from "@/db/schema";
import { scopedTo } from "@/lib/catalog/load";
import { healthDishPhoto, parseDishDescription, type HealthDish } from "./health-dishes.pure";

export { dishFactLines, healthDishPhoto, parseDishDescription, type HealthDish, type MealNutrition } from "./health-dishes.pure";

const mealNutrition = { kcal: dishes.kcalPer100g, protein: dishes.proteinG, carbs: dishes.carbsG, fat: dishes.fatG };

export { mealNutrition };

export async function loadHealthDishes(orgId: string | null): Promise<HealthDish[]> {
  const rows = await db
    .select({ publicId: dishes.publicId, name: dishes.name, description: dishes.description, image: dishes.image, ...mealNutrition })
    .from(dishes)
    .innerJoin(plans, eq(plans.id, dishes.planId))
    .where(and(eq(plans.foodCategory, "healthy"), eq(plans.active, true), eq(dishes.active, true), scopedTo(dishes.organizationId, orgId)))
    .orderBy(asc(dishes.id));
  return rows.map((r) => ({ id: r.publicId, name: r.name, photo: healthDishPhoto(r.image, r.name), ...parseDishDescription(r.description, r) }));
}
