import { and, asc, eq, gte, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { PlanType } from "@/db/schema/enums";
import type { ReleasedMealWeek } from "@/lib/health-form/meal-form";
import type { MealNutrition } from "@/lib/landing/health-dishes.pure";
import { dishPhoto } from "@/lib/landing/health-photos";
import { weekStartFor } from "@/lib/menu/week";

/** Pure dish-text helpers injected from health-dishes (which imports PG). */
export type ReleasedMealWeeksEnv = {
  parseDishDescription: (description: string | null, fields?: MealNutrition) => { blurb: string };
  dishFactLines: (description: string | null, fields?: MealNutrition) => string[];
  healthDishPhoto?: (image: { url?: string } | null, name: string) => string | null;
};

async function templateFor(db: Db, key: string): Promise<PlanType> {
  const [row] = await db.select({ template: s.foodCategories.template }).from(s.foodCategories).where(eq(s.foodCategories.key, key)).limit(1);
  return row?.template ?? (key === "healthy" ? "healthy" : "tiffin");
}

/** Released weeks of a category from the week of `fromIso` on, each with its active dishes in menu order. */
export async function releasedMealWeeks(
  db: Db,
  foodCategory: string,
  fromIso: string,
  env: ReleasedMealWeeksEnv,
): Promise<ReleasedMealWeek[]> {
  const from = weekStartFor(fromIso, await templateFor(db, foodCategory));
  const weeks = await db
    .select({ id: s.menuWeeks.id, weekStart: s.menuWeeks.weekStart })
    .from(s.menuWeeks)
    .where(and(eq(s.menuWeeks.foodCategory, foodCategory), eq(s.menuWeeks.status, "released"), gte(s.menuWeeks.weekStart, from)))
    .orderBy(asc(s.menuWeeks.weekStart));
  if (!weeks.length) return [];
  const weekIds = weeks.map((w) => w.id);
  const items = await db
    .select({
      menuWeekId: s.menuItems.menuWeekId,
      publicId: s.dishes.id,
      name: s.dishes.name,
      planKey: s.plans.key,
      description: s.dishes.description,
      image: s.dishes.image,
      kcal: s.dishes.kcalPer100g,
      protein: s.dishes.proteinG,
      carbs: s.dishes.carbsG,
      fat: s.dishes.fatG,
    })
    .from(s.menuItems)
    .innerJoin(s.dishCategories, eq(s.dishCategories.id, s.menuItems.categoryId))
    .innerJoin(s.dishes, eq(s.dishes.id, s.menuItems.dishId))
    .innerJoin(s.plans, eq(s.plans.id, s.dishes.planId))
    .where(and(sql`${s.menuItems.menuWeekId} in (select value from json_each(${JSON.stringify(weekIds)}))`, eq(s.dishes.active, true)))
    .orderBy(asc(s.dishCategories.sortOrder), asc(s.menuItems.position), asc(s.menuItems.dishId));
  const photoOf = env.healthDishPhoto ?? ((image: { url?: string } | null, name: string) => image?.url ?? dishPhoto(name));
  return weeks.map((w) => {
    const seen = new Set<string>();
    const list = items.filter((i) => i.menuWeekId === w.id && !seen.has(i.publicId) && seen.add(i.publicId));
    return {
      weekStart: w.weekStart,
      dishes: list.map(({ publicId, name, planKey, description, image, ...fields }) => ({
        publicId,
        name,
        planKey,
        photo: photoOf(image, name),
        blurb: env.parseDishDescription(description, fields).blurb,
        facts: env.dishFactLines(description, fields),
      })),
    };
  });
}
