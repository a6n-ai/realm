import type { PlanType } from "@/db/schema/enums";

/** Labels the template select on the Food categories form. A category's own name comes from food_categories. */
export const PLAN_TYPE_LABEL: Record<PlanType, string> = { tiffin: "Indian style (Monday weeks)", healthy: "Health style (Sunday drop)" };

/** A delivery option (frequency) belongs to one food category by key. An unknown plan category (nothing picked yet) fits. */
export const deliveryOptionFits = (optionCategory: string, planCategory: string | undefined): boolean =>
  planCategory === undefined || optionCategory === planCategory;
