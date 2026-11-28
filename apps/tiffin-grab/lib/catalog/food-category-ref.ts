import { ValidationError } from "@foundry/commons";
import { db } from "@/db/client";
import { foodCategories } from "@/db/schema";
import type { PlanType } from "@/db/schema/enums";
import { configCache } from "@/lib/cache";

export type FoodCategoryRef = { key: string; name: string; template: PlanType; active: boolean };

// A handful of rows read on every menu, wizard and week-math lookup; every food category write evicts it.
const refCache = configCache("food-category-ref");

export async function invalidateFoodCategories(): Promise<void> {
  await refCache.evictAll();
}

async function loadRef(): Promise<FoodCategoryRef[]> {
  return db
    .select({ key: foodCategories.key, name: foodCategories.name, template: foodCategories.template, active: foodCategories.active })
    .from(foodCategories)
    .orderBy(foodCategories.sortOrder, foodCategories.id);
}

/** `fresh`: write validation reads the DB, never another isolate's copy. */
export function foodCategoryRef(opts: { fresh?: boolean } = {}): Promise<FoodCategoryRef[]> {
  return opts.fresh ? loadRef() : refCache.getOrSet("all", loadRef);
}

/** The template of a food category key; an unknown key reads as Indian, as the column default does. */
export async function templateFor(key: string): Promise<PlanType> {
  return (await foodCategoryRef()).find((c) => c.key === key)?.template ?? "tiffin";
}

/** The key must name an active food category, or the already-stored one on an edit that keeps it. */
export async function assertFoodCategory(key: string, stored?: string) {
  const ref = (await foodCategoryRef({ fresh: true })).find((c) => c.key === key);
  if (!ref || (!ref.active && key !== stored)) throw new ValidationError("Pick an active food category");
  return ref;
}
