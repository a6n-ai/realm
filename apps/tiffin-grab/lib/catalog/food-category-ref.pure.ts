import type { PlanType } from "@/db/schema/enums";

export type FoodCategoryRef = {
  key: string;
  name: string;
  template: PlanType;
  active: boolean;
  minUnitsPerWeek: number | null;
  maxUnitsPerWeek: number | null;
  /** null: the shared delivery charge applies. */
  baseDeliveryCharge: number | null;
  /** The weekly section (meal_styles.key) it belongs to; absent on ordinary categories. */
  mealStyle?: string | null;
  unitLabel?: string | null;
  maxWeeksPerDelivery?: number | null;
};

// The two built-ins read as active even before the backfill has inserted their rows, so a deploy never hides every plan.
export const BUILT_INS: FoodCategoryRef[] = [
  { key: "tiffin", name: "Indian", template: "tiffin", active: true, minUnitsPerWeek: null, maxUnitsPerWeek: null, baseDeliveryCharge: null },
  { key: "healthy", name: "Health", template: "healthy", active: true, minUnitsPerWeek: null, maxUnitsPerWeek: null, baseDeliveryCharge: null },
];

export function mergeFoodCategoryRefs(rows: FoodCategoryRef[]): FoodCategoryRef[] {
  return [...rows, ...BUILT_INS.filter((b) => !rows.some((r) => r.key === b.key))];
}
