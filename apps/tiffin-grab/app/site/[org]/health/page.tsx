import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowRight } from "lucide-react";
import { PageIntro } from "@/components/landing/public-shell";
import { BuildTiffinLink } from "@/components/landing/build-tiffin-link";
import { DeliverySection } from "@/components/landing/delivery-section";
import { FAQS } from "@/components/landing/faqs";
import { DishGrid, HealthPricing } from "@/components/landing/health/sections";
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

export const metadata: Metadata = pageMeta(`Healthy Meal Plans Delivered | ${HEALTH_BRAND_NAME}`, "Balanced, portion-measured meals cooked fresh and delivered to your door on a weekly plan.", "/");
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
      <div className="lp-wrap lp-section">
        <PageIntro
          eyebrow={HEALTH_BRAND_NAME}
          title={<>Eat well, <span className="c-accent">every day.</span></>}
          lede="Balanced meals cooked fresh and delivered weekly. Pick a plan, see the menu, and we handle the rest."
        >
          <div className="lp-actions lp-actions--start">
            <BuildTiffinLink href="/subscribe?mode=healthy" className="lp-cta">Start a plan<ArrowRight aria-hidden className="size-4" strokeWidth={2.2} /></BuildTiffinLink>
            <Link href="/menu" className="lp-textlink">See this week&apos;s menu<ArrowRight aria-hidden className="size-4" strokeWidth={2} /></Link>
          </div>
        </PageIntro>
      </div>
      <DishGrid dishes={dishes} />
      <HealthPricing perMeal={perMeal} weeks={WEEK_EXAMPLES} money={money} />
      <Faq items={FAQS} />
      <section className="lp-section" aria-labelledby="tg-deliver">
        <Suspense fallback={null}><DeliverySection orgId={orgId} meal="meal" /></Suspense>
      </section>
    </div>
  );
}
