import type { PlanType } from "@/db/schema/enums";

export const PLAN_TYPE_LABEL: Record<PlanType, string> = { tiffin: "Indian", healthy: "Health" };

/** A delivery option (frequency) belongs to one category; null means Indian. Unknown plan type (nothing picked yet) fits. */
export const deliveryOptionFits = (optionPlanType: PlanType | null | undefined, planType: PlanType | undefined): boolean =>
  planType === undefined || (optionPlanType ?? "tiffin") === planType;
