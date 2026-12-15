import { ValidationError } from "@foundry/commons";
import { db } from "@/db/client";
import { foodCategories } from "@/db/schema";
import type { PlanType } from "@/db/schema/enums";
import { configCache } from "@/lib/cache";
import { mergeFoodCategoryRefs, type FoodCategoryRef } from "./food-category-ref.pure";

export type { FoodCategoryRef };

// A handful of rows read on every menu, wizard and week-math lookup; every food category write evicts it.
const refCache = configCache("food-category-ref");

export async function invalidateFoodCategories(): Promise<void> {
  await refCache.evictAll();
}

async function loadRef(): Promise<FoodCategoryRef[]> {
  const rows = await db
    .select({
      key: foodCategories.key, name: foodCategories.name, template: foodCategories.template, active: foodCategories.active,
      minUnitsPerWeek: foodCategories.minUnitsPerWeek, maxUnitsPerWeek: foodCategories.maxUnitsPerWeek, baseDeliveryCharge: foodCategories.baseDeliveryCharge,
    })
    .from(foodCategories)
    .orderBy(foodCategories.sortOrder, foodCategories.id)
    .then((r) => r.map((c) => ({ ...c, baseDeliveryCharge: c.baseDeliveryCharge == null ? null : Number(c.baseDeliveryCharge) })));
  return mergeFoodCategoryRefs(rows);
}

/** `fresh`: write validation reads the DB, never another isolate's copy. */
export function foodCategoryRef(opts: { fresh?: boolean } = {}): Promise<FoodCategoryRef[]> {
  return opts.fresh ? loadRef() : refCache.getOrSet("all", loadRef);
}

/** The template of a food category key; an unknown key reads as Indian, as the column default does. */
export async function templateFor(key: string): Promise<PlanType> {
  return (await foodCategoryRef()).find((c) => c.key === key)?.template ?? "tiffin";
}

/** A write may name any known category, inactive included (staff set up before going live); unknown keys are rejected. */
export async function assertFoodCategory(key: string) {
  const ref = (await foodCategoryRef({ fresh: true })).find((c) => c.key === key);
  if (!ref) throw new ValidationError("Pick a food category");
  return ref;
}
