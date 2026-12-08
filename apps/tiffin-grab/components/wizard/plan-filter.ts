import { listableMealSizes, type ClientCatalogSnapshot } from "@/lib/catalog/types";

// A plan with no meal sizes is hidden: no order could be created for it.
export function selectablePlans(catalog: ClientCatalogSnapshot): ClientCatalogSnapshot["plans"] {
  return catalog.plans.filter((p) => listableMealSizes(catalog.mealSizes).some((m) => m.planKey === p.key));
}
