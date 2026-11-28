import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";
import { BuildTiffinLink } from "@/components/landing/build-tiffin-link";
import type { HealthDish } from "@/lib/landing/health-dishes";

const START = "/subscribe?mode=healthy";

function SectionHead({ id, kicker, title, lede, aside }: { id: string; kicker: string; title: ReactNode; lede?: ReactNode; aside?: ReactNode }) {
  return (
    <header className="hg-head">
      <div className="flex flex-col gap-3">
        <span className="lp-kicker">{kicker}</span>
        <h2 id={id} className="lp-h2">{title}</h2>
        {lede ? <p className="lp-lede">{lede}</p> : null}
      </div>
      {aside}
    </header>
  );
}

const MACRO_LABELS = [["kcal", "kcal"], ["protein", "protein"], ["carbs", "carbs"], ["fat", "fat"]] as const;

function DishCard({ dish }: { dish: HealthDish }) {
  const m = dish.macros;
  return (
    <li className="lp-tile hg-dish">
      <h3 className="lp-tile__title">{dish.name}</h3>
      {dish.blurb ? <p className="lp-note !mt-0">{dish.blurb}</p> : null}
      {m ? (
        <dl className="hg-macros">
          {MACRO_LABELS.map(([k, label]) => (
            <div key={k}>
              <dt>{label}</dt>
              <dd>{m[k]}{k === "kcal" ? "" : "g"}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {dish.allergens.length > 0 ? <p className="hg-allergens"><span>Contains</span> {dish.allergens.join(", ")}</p> : null}
    </li>
  );
}

export function DishGrid({ dishes }: { dishes: HealthDish[] }) {
  return (
    <section className="lp-section" aria-labelledby="hg-dishes">
      <div className="lp-wrap flex flex-col gap-8">
        <SectionHead
          id="hg-dishes"
          kicker="The menu"
          title={<>Chef-made, macros <span className="c-accent">counted.</span></>}
          lede="Every dish is cooked to a standard recipe, so the numbers on the card are the numbers in the box."
          aside={<Link href="/menu" className="lp-textlink">See this week&apos;s menu<ArrowRight aria-hidden className="size-4" strokeWidth={2} /></Link>}
        />
        {dishes.length > 0 ? (
          <ul className="hg-dishes">{dishes.map((d) => <DishCard key={d.id} dish={d} />)}</ul>
        ) : (
          <p className="lp-lede">The dishes are on their way. Check back shortly.</p>
        )}
      </div>
    </section>
  );
}

export function HealthPricing({ perMeal, weeks, money }: { perMeal: number | null; weeks: number[]; money: (n: number) => string }) {
  return (
    <section className="lp-section" aria-labelledby="hg-pricing">
      <div className="lp-wrap flex flex-col gap-8">
        <SectionHead
          id="hg-pricing"
          kicker="Pricing"
          title={<>One price per <span className="c-accent">meal.</span></>}
          lede="No tiers to decode. Pick how many meals a week, and the rate stays the same."
          aside={<Link href="/pricing" className="lp-textlink">Plans and prices<ArrowRight aria-hidden className="size-4" strokeWidth={2} /></Link>}
        />
        {perMeal != null ? (
          <div className="hg-price">
            <div className="lp-tile hg-price__rate">
              <span className="lp-kicker">Per meal</span>
              <strong className="hg-price__fig">{money(perMeal)}</strong>
              <p className="lp-note !mt-0">Delivered fresh. Pause or move a day before the cutoff.</p>
              <BuildTiffinLink href={START} className="lp-cta">Start a plan<ArrowRight aria-hidden className="size-4" strokeWidth={2.2} /></BuildTiffinLink>
            </div>
            <ul className="hg-week">
              {weeks.map((n) => (
                <li key={n} className="lp-tile">
                  <span className="lp-note !mt-0">{n} meals a week</span>
                  <strong className="hg-week__fig">{money(perMeal * n)}</strong>
                  <span className="lp-note !mt-0">per week</span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="lp-lede">Prices are on their way. Check back shortly.</p>
        )}
      </div>
    </section>
  );
}
