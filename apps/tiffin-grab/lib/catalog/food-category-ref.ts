import { ValidationError } from "@foundry/commons";
import { db } from "@/db/client";
import { foodCategories } from "@/db/schema";
import type { PlanType } from "@/db/schema/enums";
import { configCache } from "@/lib/cache";

export type FoodCategoryRef = {
  key: string; name: string; template: PlanType; active: boolean;
  minUnitsPerWeek: number | null; maxUnitsPerWeek: number | null;
  /** null: the shared delivery charge applies. */
  baseDeliveryCharge: number | null;
};

// A handful of rows read on every menu, wizard and week-math lookup; every food category write evicts it.
const refCache = configCache("food-category-ref");

export async function invalidateFoodCategories(): Promise<void> {
  await refCache.evictAll();
}

// The two built-ins read as active even before the backfill has inserted their rows, so a deploy never hides every plan.
const BUILT_INS: FoodCategoryRef[] = [
  { key: "tiffin", name: "Indian", template: "tiffin", active: true, minUnitsPerWeek: null, maxUnitsPerWeek: null, baseDeliveryCharge: null },
  { key: "healthy", name: "Health", template: "healthy", active: true, minUnitsPerWeek: null, maxUnitsPerWeek: null, baseDeliveryCharge: null },
];

async function loadRef(): Promise<FoodCategoryRef[]> {
  const rows = await db
    .select({
      key: foodCategories.key, name: foodCategories.name, template: foodCategories.template, active: foodCategories.active,
      minUnitsPerWeek: foodCategories.minUnitsPerWeek, maxUnitsPerWeek: foodCategories.maxUnitsPerWeek, baseDeliveryCharge: foodCategories.baseDeliveryCharge,
    })
    .from(foodCategories)
    .orderBy(foodCategories.sortOrder, foodCategories.id)
    .then((r) => r.map((c) => ({ ...c, baseDeliveryCharge: c.baseDeliveryCharge == null ? null : Number(c.baseDeliveryCharge) })));
  return [...rows, ...BUILT_INS.filter((b) => !rows.some((r) => r.key === b.key))];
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
