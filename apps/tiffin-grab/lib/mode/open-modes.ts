import "server-only";
import type { PlanType } from "@/db/schema/enums";
import { loadCatalogSnapshot } from "@/lib/catalog/load";

/** Templates that sell something: a plan with at least one meal size (the test /subscribe uses for "open soon"). */
export async function openModes(orgId: string | null): Promise<PlanType[]> {
  const { plans, mealSizes } = await loadCatalogSnapshot(orgId);
  return [...new Set(plans.filter((p) => mealSizes.some((m) => m.planKey === p.key)).map((p) => p.planType))];
}
