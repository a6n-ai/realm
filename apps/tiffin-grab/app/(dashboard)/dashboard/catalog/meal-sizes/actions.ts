"use server";

import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction } from "@/lib/actions/staff-action";
import { assertFoodCategory } from "@/lib/catalog/food-category-ref";
import { setTrialSettings } from "@/lib/trial/trial-settings.service";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";

export async function saveTrialSettings(
  foodCategory: string,
  input: { frequencyKey: string | null; maxDays: number | null; minUnits: number | null },
): Promise<ActionResult> {
  return staffAction({ guard: { catalog: ["write"] }, revalidate: ["/dashboard/catalog/meal-sizes"] }, async () => {
    await assertFoodCategory(foodCategory);
    await setTrialSettings(input, await resolveRequestOrg(), foodCategory);
  });
}
