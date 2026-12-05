import type { Metadata } from "next";
import { Suspense } from "react";
import { DeliverySection } from "@/components/landing/delivery-section";
import { EXPLODED_DISH, Exploded } from "@/components/landing/health/exploded";
import { Closing, DishGrid, HealthFlow, HealthHero, HealthPricing, Packed, PrepLine, Statement } from "@/components/landing/health/sections";
import { Faq } from "@/components/landing/home/sections";
import { HEALTH_BRAND_NAME } from "@/lib/brand";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { listableMealSizes } from "@/lib/catalog/types";
import { loadFaqGroups } from "@/lib/landing/faq-data";
import { loadHealthDishes } from "@/lib/landing/health-dishes";
import { pageMeta } from "@/lib/landing/meta";
import { effectivePrice } from "@/lib/pricing";
import { getMoneyFormatter } from "@/lib/settings";
import { siteOrgId } from "@/lib/tenant/site-org";
import "@/components/landing/styles/home.css";
import { TEMPLATES } from "@/lib/catalog/templates";

export const metadata: Metadata = pageMeta(`Healthy Meal Plans Delivered | ${HEALTH_BRAND_NAME}`, "Chef-made meals with the macros counted, delivered once or twice a week and sealed to keep 15 days in the fridge.", "/");
export const revalidate = 3600;
export const dynamic = "error";

const WEEK_EXAMPLES = [3, 5, 7];

export default async function HealthHomePage({ params }: { params: Promise<{ org: string }> }) {
  const orgId = await siteOrgId((await params).org);
  const [dishes, catalog, money, faqGroups] = await Promise.all([loadHealthDishes(orgId), loadCatalogSnapshot(orgId), getMoneyFormatter(), loadFaqGroups(orgId, "healthgrab")]);
  const faqs = faqGroups.flatMap((g) => g.items);
  const rates = listableMealSizes(catalog.mealSizes)
    .filter((m) => !m.trial && catalog.plans.some((p) => p.key === m.planKey && TEMPLATES[p.planType].site === "healthgrab"))
    .map((m) => effectivePrice(m.basePrice, m));
  const perMeal = rates.length > 0 ? Math.min(...rates) : null;
  const boxed = dishes.find((d) => d.name === EXPLODED_DISH);

  return (
    <div className="lp">
      <HealthHero />
      <Statement />
      <DishGrid dishes={dishes} />
      <Packed />
      <HealthFlow />
      {boxed?.macros ? <Exploded dish={{ ...boxed, macros: boxed.macros }} /> : null}
      <PrepLine />
      <HealthPricing more perMeal={perMeal} weeks={WEEK_EXAMPLES} money={money} />
      {faqs.length > 0 ? <Faq items={faqs} /> : null}
      <section className="lp-section" aria-labelledby="tg-deliver">
        <Suspense fallback={null}><DeliverySection orgId={orgId} meal="delivery" start={{ href: "/subscribe?mode=healthy", label: "Start a plan" }} /></Suspense>
      </section>
      <Closing />
    </div>
  );
}
