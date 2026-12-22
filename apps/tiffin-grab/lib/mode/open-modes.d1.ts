import type { Db } from "@/db/d1/client";
import type { PlanType } from "@/db/schema/enums";
import { loadCatalogSnapshotCachedD1 } from "@/lib/catalog/load.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";

/** Templates that sell something: a plan with at least one meal size (the test /subscribe uses for "open soon"). */
export async function openModesD1(db: Db, orgId: string | null): Promise<PlanType[]> {
  const { plans, mealSizes } = await loadCatalogSnapshotCachedD1(db, await getAppSettingsD1(db), orgId);
  return [...new Set(plans.filter((p) => mealSizes.some((m) => m.planKey === p.key)).map((p) => p.planType))];
}
