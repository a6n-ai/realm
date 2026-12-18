"use server";

import { staffAction } from "@/lib/actions/staff-action.d1";
import type { ActionResult } from "@/lib/actions/action-result";
import { db } from "@/db/d1/client";
import { setMealTypes as setMealTypesD1 } from "@/lib/menu/meal-types-settings.d1";
import { menuService } from "@/lib/wire/menu-pages.d1";
import { currentUserId } from "@/lib/services/session-user.d1";
import type { MealTypesSettings } from "@/lib/menu/meal-types";

// Slot edits + theme feed the catalog snapshot (catalog: true) AND the published-week cache;
// evict both so subscribe/ordering and the public poster see the change on the next request.
export async function saveMealTypes(cfg: MealTypesSettings): Promise<ActionResult> {
  return staffAction({ guard: { settings: ["write"] }, revalidate: ["/dashboard/settings"], catalog: true }, async () => {
    await setMealTypesD1(db, cfg, { actorId: await currentUserId() });
    await menuService.evictPublishedCache();
  });
}
