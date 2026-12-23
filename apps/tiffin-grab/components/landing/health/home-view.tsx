import { EXPLODED_DISH, Exploded } from "@/components/landing/health/exploded";
import { Closing, DishGrid, HealthFlow, HealthHero, HealthPricing, Packed, PrepLine, Statement } from "@/components/landing/health/sections";
import { Faq } from "@/components/landing/home/sections";
import type { ReactNode } from "react";
import { formatMoney } from "@foundry/commons";
import type { healthHomePageDataD1 as healthHomePageData } from "@/lib/landing/health-home.page-data.d1";

const WEEK_EXAMPLES = [3, 5, 7];

export function HealthHomeView({ dishes, currency, perMeal, faqs, delivery }: Awaited<ReturnType<typeof healthHomePageData>> & { delivery: ReactNode }) {
  const money = (amount: number) => formatMoney(amount, currency);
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
        {delivery}
      </section>
      <Closing />
    </div>
  );
}
