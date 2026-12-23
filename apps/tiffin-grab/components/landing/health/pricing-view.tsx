import { dashless } from "@/components/landing/public-shell-view";
import { Closing, HealthPricing, Included, PageHero } from "@/components/landing/health/sections";
import { effectivePrice } from "@/lib/pricing";
import { formatMoney } from "@foundry/commons";
import type { healthPricingPageDataD1 as healthPricingPageData } from "@/lib/landing/health-pricing.page-data.d1";

const WEEK_EXAMPLES = [3, 5, 7];

export function HealthPricingView({ currency, perMeal, plans }: Awaited<ReturnType<typeof healthPricingPageData>>) {
  const money = (amount: number) => formatMoney(amount, currency);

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
