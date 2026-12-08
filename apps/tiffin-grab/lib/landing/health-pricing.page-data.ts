import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { TEMPLATES } from "@/lib/catalog/templates";
import { listableMealSizes } from "@/lib/catalog/types";
import { effectivePrice } from "@/lib/pricing";
import { getAppSettings } from "@/lib/settings";

export async function healthPricingPageData(organizationId: string | null) {
  const [{ currency }, catalog] = await Promise.all([getAppSettings(), loadCatalogSnapshot(organizationId)]);
  const sizes = listableMealSizes(catalog.mealSizes);
  // The snapshot holds active plans of active categories; the Health site shows those on the Health template.
  const plans = catalog.plans
    .filter((p) => TEMPLATES[p.planType].site === "healthgrab")
    .map((p) => ({ ...p, sizes: sizes.filter((m) => m.planKey === p.key && !m.trial).sort((a, b) => effectivePrice(a.basePrice, a) - effectivePrice(b.basePrice, b)) }))
    .filter((p) => p.sizes.length > 0);

  const rates = plans.flatMap((p) => p.sizes.map((m) => effectivePrice(m.basePrice, m)));
  const perMeal = rates.length > 0 ? Math.min(...rates) : null;
  return {
    currency,
    perMeal,
    plans: plans.map(({ key, name, description, sizes }) => ({ key, name, description, sizes: sizes.map(({ id: _id, planId: _planId, ...m }) => m) })),
  };
}
