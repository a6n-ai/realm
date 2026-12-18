"use server";

import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction } from "@/lib/actions/staff-action.d1";
import { db } from "@/db/d1/client";
import { assertFoodCategory as assertFoodCategoryD1 } from "@/lib/catalog/food-category-ref.d1";

const assertFoodCategory = (key: string) => assertFoodCategoryD1(db, key);
import { setTrialSettings } from "@/lib/trial/trial-settings.service";
import { requireStaffOrg } from "@/lib/auth/org-access.d1";

export async function saveTrialSettings(
  foodCategory: string,
  input: { frequencyKey: string | null; maxDays: number | null; minUnits: number | null },
): Promise<ActionResult> {
  return staffAction({ guard: { catalog: ["write"] }, revalidate: ["/dashboard/catalog/meal-sizes"] }, async () => {
    await assertFoodCategory(foodCategory);
    await setTrialSettings(input, await requireStaffOrg(), foodCategory);
  });
}
