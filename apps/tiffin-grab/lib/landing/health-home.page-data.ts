import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { TEMPLATES } from "@/lib/catalog/templates";
import { listableMealSizes } from "@/lib/catalog/types";
import { loadFaqGroups } from "@/lib/landing/faq-data";
import { loadHealthDishes } from "@/lib/landing/health-dishes";
import { effectivePrice } from "@/lib/pricing";
import { getAppSettings } from "@/lib/settings";

export async function healthHomePageData(orgId: string | null) {
  const [dishes, catalog, { currency }, faqGroups] = await Promise.all([loadHealthDishes(orgId), loadCatalogSnapshot(orgId), getAppSettings(), loadFaqGroups(orgId, "healthgrab")]);
  const faqs = faqGroups.flatMap((g) => g.items);
  const rates = listableMealSizes(catalog.mealSizes)
    .filter((m) => !m.trial && catalog.plans.some((p) => p.key === m.planKey && TEMPLATES[p.planType].site === "healthgrab"))
    .map((m) => effectivePrice(m.basePrice, m));
  const perMeal = rates.length > 0 ? Math.min(...rates) : null;
  return { dishes, currency, perMeal, faqs };
}
