import { ValidationError } from "@foundry/commons";
import type { PlanType } from "@/db/schema/enums";
import { templateOf, weeklyLimits } from "@/lib/catalog/templates";

/** Checked against the merged value (the stored row plus the patch), so a patch of one limit is held to the other. */
export function assertWeeklyLimits(c: {
  template: PlanType;
  mealStyle?: string | null;
  minUnitsPerWeek: number | null;
  maxUnitsPerWeek: number | null;
}) {
  const { min, max } = weeklyLimits(c, templateOf(c), { minTiffinsPerWeek: 1, maxTiffinsPerWeek: 7 });
  if (min > max) throw new ValidationError("The weekly minimum can't be above the maximum");
  if (templateOf(c).ordering === "days" && c.maxUnitsPerWeek != null && c.maxUnitsPerWeek > 7) {
    throw new ValidationError("A plan by eating days has at most 7 a week");
  }
}
