import "server-only";
import { and, asc, eq, gte, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { dishCategories, dishes, menuItems, menuWeeks, plans } from "@/db/schema";
import { templateFor } from "@/lib/catalog/food-category-ref";
import type { ReleasedMealWeek } from "@/lib/health-form/meal-form";
import { dishFactLines, healthDishPhoto, mealNutrition, parseDishDescription } from "@/lib/landing/health-dishes";
import { weekStartFor } from "@/lib/menu/week";

/** Released weeks of a category from the week of `fromIso` on, each with its active dishes in menu order. */
export async function releasedMealWeeks(foodCategory: string, fromIso: string): Promise<ReleasedMealWeek[]> {
  const from = weekStartFor(fromIso, await templateFor(foodCategory));
  const weeks = await db
    .select({ id: menuWeeks.id, weekStart: menuWeeks.weekStart })
    .from(menuWeeks)
    .where(and(eq(menuWeeks.foodCategory, foodCategory), eq(menuWeeks.status, "released"), gte(menuWeeks.weekStart, from)))
    .orderBy(asc(menuWeeks.weekStart));
  if (!weeks.length) return [];
  const items = await db
    .select({ menuWeekId: menuItems.menuWeekId, publicId: dishes.publicId, name: dishes.name, planKey: plans.key, description: dishes.description, image: dishes.image, ...mealNutrition })
    .from(menuItems)
    .innerJoin(dishCategories, eq(dishCategories.id, menuItems.categoryId))
    .innerJoin(dishes, eq(dishes.id, menuItems.dishId))
    .innerJoin(plans, eq(plans.id, dishes.planId))
    .where(and(inArray(menuItems.menuWeekId, weeks.map((w) => w.id)), eq(dishes.active, true)))
    .orderBy(asc(dishCategories.sortOrder), asc(menuItems.position), asc(menuItems.dishId));
  return weeks.map((w) => {
    const seen = new Set<string>();
    const list = items.filter((i) => i.menuWeekId === w.id && !seen.has(i.publicId) && seen.add(i.publicId));
    return { weekStart: w.weekStart, dishes: list.map(({ publicId, name, planKey, description, image, ...fields }) => ({ publicId, name, planKey, photo: healthDishPhoto(image, name), blurb: parseDishDescription(description).blurb, facts: dishFactLines(description, fields) })) };
  });
}
