import type { Metadata } from "next";
import { Suspense } from "react";
import { DeliverySection } from "@/components/landing/delivery-section";
import { HEALTH_FAQS } from "@/components/landing/health/faqs";
import { DishGrid, HealthFlow, HealthHero, HealthPricing, Packed } from "@/components/landing/health/sections";
import { Faq } from "@/components/landing/home/sections";
import { HEALTH_BRAND_NAME } from "@/lib/brand";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { listableMealSizes } from "@/lib/catalog/types";
import { loadHealthDishes } from "@/lib/landing/health-dishes";
import { pageMeta } from "@/lib/landing/meta";
import { effectivePrice } from "@/lib/pricing";
import { getMoneyFormatter } from "@/lib/settings";
import { siteOrgId } from "@/lib/tenant/site-org";
import "@/components/landing/styles/home.css";

export const metadata: Metadata = pageMeta(`Healthy Meal Plans Delivered | ${HEALTH_BRAND_NAME}`, "Chef-made meals with the macros counted, delivered once or twice a week and sealed to keep 15 days in the fridge.", "/");
export const revalidate = 3600;
export const dynamic = "error";

const WEEK_EXAMPLES = [3, 5, 7];

export default async function HealthHomePage({ params }: { params: Promise<{ org: string }> }) {
  const orgId = await siteOrgId((await params).org);
  const [dishes, catalog, money] = await Promise.all([loadHealthDishes(orgId), loadCatalogSnapshot(orgId), getMoneyFormatter()]);
  const rates = listableMealSizes(catalog.mealSizes)
    .filter((m) => !m.trial && catalog.plans.some((p) => p.key === m.planKey && p.planType === "healthy"))
    .map((m) => effectivePrice(m.basePrice, m));
  const perMeal = rates.length > 0 ? Math.min(...rates) : null;

  return (
    <div className="lp">
      <HealthHero dishes={dishes} perMeal={perMeal} money={money} />
      <HealthFlow />
      <DishGrid dishes={dishes} />
      <Packed />
      <HealthPricing perMeal={perMeal} weeks={WEEK_EXAMPLES} money={money} />
      <Faq items={HEALTH_FAQS} />
      <section className="lp-section" aria-labelledby="tg-deliver">
        <Suspense fallback={null}><DeliverySection orgId={orgId} meal="delivery" start={{ href: "/subscribe?mode=healthy", label: "Start a plan" }} /></Suspense>
      </section>
    </div>
  );
}
