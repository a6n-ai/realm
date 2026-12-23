import type { PlanType } from "@/db/schema/enums";
import { TEMPLATES } from "@/lib/catalog/templates";

/** Labels the template select on the Food categories form. A category's own name comes from food_categories. */
export const PLAN_TYPE_LABEL: Record<PlanType, string> = { tiffin: TEMPLATES.tiffin.label, healthy: TEMPLATES.healthy.label };

/** A delivery option (frequency) belongs to one food category by key. An unknown plan category (nothing picked yet) fits. */
export const deliveryOptionFits = (optionCategory: string, planCategory: string | undefined): boolean =>
  planCategory === undefined || optionCategory === planCategory;
