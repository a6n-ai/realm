import { ValidationError } from "@foundry/commons";
import { asc } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { PlanType } from "@/db/schema/enums";
import { templateOf, type Template } from "./templates";
import { BUILT_INS, mergeFoodCategoryRefs, type FoodCategoryRef } from "./food-category-ref.pure";

export { BUILT_INS, mergeFoodCategoryRefs, type FoodCategoryRef };

export async function foodCategoryRef(db: Db): Promise<FoodCategoryRef[]> {
  const rows = await db
    .select({
      key: s.foodCategories.key,
      name: s.foodCategories.name,
      template: s.foodCategories.template,
      active: s.foodCategories.active,
      minUnitsPerWeek: s.foodCategories.minUnitsPerWeek,
      maxUnitsPerWeek: s.foodCategories.maxUnitsPerWeek,
      baseDeliveryCharge: s.foodCategories.baseDeliveryCharge,
      mealStyle: s.foodCategories.mealStyle,
      unitLabel: s.foodCategories.unitLabel,
      maxWeeksPerDelivery: s.foodCategories.maxWeeksPerDelivery,
    })
    .from(s.foodCategories)
    .orderBy(asc(s.foodCategories.sortOrder), asc(s.foodCategories.id));
  return mergeFoodCategoryRefs(
    rows.map((c) => ({
      ...c,
      baseDeliveryCharge: c.baseDeliveryCharge == null ? null : Number(c.baseDeliveryCharge),
    })),
  );
}

/** The template of a food category key; an unknown key reads as Indian, as the column default does. */
export async function templateFor(db: Db, key: string): Promise<PlanType> {
  return (await foodCategoryRef(db)).find((c) => c.key === key)?.template ?? "tiffin";
}

/** What the category means for ordering (see templateOf); an unknown key reads as Indian. */
export async function rulesFor(db: Db, key: string): Promise<Template> {
  return templateOf((await foodCategoryRef(db)).find((c) => c.key === key) ?? { template: "tiffin" });
}

/** A write may name any known category, inactive included (staff set up before going live); unknown keys are rejected. */
export async function assertFoodCategory(db: Db, key: string): Promise<FoodCategoryRef> {
  const ref = (await foodCategoryRef(db)).find((c) => c.key === key);
  if (!ref) throw new ValidationError("Pick a food category");
  return ref;
}
