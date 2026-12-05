import type { Metadata } from "next";
import { dashless } from "@/components/landing/public-shell";
import { Closing, HealthPricing, Included, PageHero } from "@/components/landing/health/sections";
import { HEALTH_BRAND_NAME } from "@/lib/brand";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { listableMealSizes } from "@/lib/catalog/types";
import { pageMeta } from "@/lib/landing/meta";
import { effectivePrice } from "@/lib/pricing";
import { getMoneyFormatter } from "@/lib/settings";
import { siteOrgId } from "@/lib/tenant/site-org";
import { TEMPLATES } from "@/lib/catalog/templates";

export const metadata: Metadata = pageMeta(`Plans and Pricing | ${HEALTH_BRAND_NAME}`, "HealthGrab plans: every meal size and its rate per meal.", "/pricing");
export const revalidate = 300;
export const dynamic = "error";

const WEEK_EXAMPLES = [3, 5, 7];

export default async function HealthPricingPage({ params }: { params: Promise<{ org: string }> }) {
  const organizationId = await siteOrgId((await params).org);
  const [money, catalog] = await Promise.all([getMoneyFormatter(), loadCatalogSnapshot(organizationId)]);
  const sizes = listableMealSizes(catalog.mealSizes);
  // The snapshot holds active plans of active categories; the Health site shows those on the Health template.
  const plans = catalog.plans
    .filter((p) => TEMPLATES[p.planType].site === "healthgrab")
    .map((p) => ({ ...p, sizes: sizes.filter((m) => m.planKey === p.key && !m.trial).sort((a, b) => effectivePrice(a.basePrice, a) - effectivePrice(b.basePrice, b)) }))
    .filter((p) => p.sizes.length > 0);

  const rates = plans.flatMap((p) => p.sizes.map((m) => effectivePrice(m.basePrice, m)));
  const perMeal = rates.length > 0 ? Math.min(...rates) : null;

  return (
    <div className="lp">
      <PageHero script="Plans and pricing," title="pay by the meal." lede="Pick how many meals you want each week. The rate per meal stays the same." />
      <HealthPricing perMeal={perMeal} weeks={WEEK_EXAMPLES} money={money} />
      {plans.length > 0 ? (
        <section className="lp-section hg-reveal" aria-labelledby="hg-sizes">
          <div className="lp-wrap flex flex-col gap-8">
            <h2 id="hg-sizes" className="lp-h2 hg-center">Sizes and <span className="c-accent">rates.</span></h2>
            <div className="hg-sizes">
              {plans.map((p) => (
                <section key={p.key} aria-label={p.name}>
                  <h3>{p.name}</h3>
                  {p.description ? <p>{p.description}</p> : null}
                  <ul>
                    {p.sizes.map((m) => (
                      <li key={m.publicId}><span>{dashless(m.name)}</span><strong>{money(effectivePrice(m.basePrice, m))}</strong></li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </div>
        </section>
      ) : null}
      <Included />
      <Closing />
    </div>
  );
}
