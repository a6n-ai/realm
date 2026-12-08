import { WEEK_DAYS } from "@/lib/deliveries/schedule/delivery-days";
import Link from "next/link";
import { MealSizePrice } from "@/components/wizard/meal-size-price";
import { PageIntro, dashless } from "@/components/landing/public-shell-view";
import { ArrowRight, ChevronDown } from "lucide-react";
import { MealParts } from "@/components/landing/meal-parts";
import { PriceMath } from "@/components/landing/price-math";
import { makeCategoryLook } from "@/components/kit/category-look";
import { effectivePrice } from "@/lib/pricing";
import { sizeAnchor, sizePath } from "@/lib/routing/apex";
import { RevealSize, SizeLink } from "@/components/landing/pricing/size-nav";
import { PlanPicks } from "@/components/landing/pricing/plan-picks";
import { BuildTiffinLink } from "@/components/landing/build-tiffin-link";
import { trialLength } from "@/lib/landing/live-figures";
import { isWeekendDay } from "@foundry/commons/util/dates";
import type { ReactNode } from "react";
import { formatMoney } from "@foundry/commons";
import type { pricingPageData } from "@/lib/landing/pricing.page-data";

const DIET_LABEL: Record<string, string> = { veg: "Veg", "non-veg": "Non-veg" };
// Rows per plan before "Show N more sizes": the trial plus the cheapest few cover most choices.
const VISIBLE_SIZES = 5;

export function PricingPageView({ currency, schemas, from, trial, plans, sized: sizedKeys, images, weeksOff, mathPlans, lengths, frequencies, weekdayFreq, bounds, maxPct, reviews }: Awaited<ReturnType<typeof pricingPageData>> & { reviews: ReactNode }) {
  const money = (amount: number) => formatMoney(amount, currency);
  const sized = new Set(sizedKeys);

  return (
    <>
    {schemas.map((html, i) => <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: html }} />)}
    <div className="lp-wrap lp-section flex flex-col gap-[clamp(56px,8vw,96px)]">
      <div className="pr-hero">
      <PageIntro
          eyebrow="Plans and pricing"
          title={<>Home cooked lunch from <span className="c-accent">{from != null ? money(from) : "us"}</span></>}
          lede="One rate per tiffin. Pick a ready plan or adjust your own."
      >
        <div className="lp-actions lp-actions--start">
          <a href="#picks" className="lp-cta">See ready plans<ArrowRight aria-hidden className="size-4" strokeWidth={2.2} /></a>
          <BuildTiffinLink href="/subscribe" className="lp-textlink">Build my tiffin<ArrowRight aria-hidden className="size-4" strokeWidth={2} /></BuildTiffinLink>
        </div>
      </PageIntro>
      {/* The trial is the low-commitment way in: shown beside the price, only while one is offered. */}
      {trial ? (
        <aside className="lp-tile pr-trial" aria-labelledby="pr-trial-title">
          <h2 id="pr-trial-title" className="lp-tile__title">Not sure yet?</h2>
          <p className="pr-trial__lead">Try {trialLength(trial)} first.</p>
          <p className="lp-from lp-from--lg"><strong>{money(trial.rate)}</strong><span>a tiffin</span></p>
          <Link prefetch={false} href={trial.href} className="lp-cta">Start a trial</Link>
        </aside>
      ) : null}
      </div>

      <PlanPicks
        plans={plans.map((p) => ({
          key: p.key,
          label: DIET_LABEL[p.key] ?? p.name,
          sizes: p.sizes.filter((m) => !m.trial).map((m) => ({
            id: m.publicId,
            name: dashless(m.name),
            rate: effectivePrice(m.basePrice, m),
            days: (m.allowedDays && m.allowedDays.length > 0 ? m.allowedDays : WEEK_DAYS).filter((d) => m.servesWeekends || (!isWeekendDay(d))),
            parts: m.components,
            kcalMin: m.kcalMin,
            kcalMax: m.kcalMax,
          })),
        }))}
        lengths={lengths}
        weekdayFreq={weekdayFreq}
        maxPct={maxPct}
        currency={currency}
      />

      <section aria-labelledby="tg-adjust" className="lp-adjust">
        <div className="lp-head lp-head--split">
          <h2 id="tg-adjust" className="lp-h2">Or build your <span className="c-accent">own.</span></h2>
        </div>
        <PriceMath plans={mathPlans} lengths={lengths} frequencies={frequencies} bounds={bounds} maxPct={maxPct} />
      </section>

      <RevealSize />
      {plans.length > 0 ? (
        <details className="lp-all">
        <summary className="lp-all__sum"><h2 className="lp-h2">All sizes and <span className="c-accent">prices.</span></h2><ChevronDown aria-hidden className="lp-all__chev size-5" strokeWidth={2} /></summary>
        <section aria-label="Per tiffin rates" className="lp-rates">
          {/* Phones show one diet at a time; the switch is native radios, so it needs no script, works by
              keyboard and keeps every size in the HTML. Desktop shows both cards side by side. */}
          {plans.length > 1 ? (
            <div className="lp-diet" role="radiogroup" aria-label="Diet">
              {plans.map((p, i) => (
                <label key={p.key} className="lp-diet__opt" data-plan={p.key}>
                  <input type="radio" name="diet" value={p.key} defaultChecked={i === 0} className="sr-only" />
                  <span>{DIET_LABEL[p.key] ?? p.name}</span>
                </label>
              ))}
            </div>
          ) : null}
          <div className="lp-plans">
            {plans.map((p) => {
              const look = makeCategoryLook();
              const rates = p.sizes.map((m) => effectivePrice(m.basePrice, m));
              const from = Math.min(...rates), to = Math.max(...rates);
              return (
                // One card per diet: what it is, where its rates start, the way in, then every size.
                <div key={p.key} className="lp-tile lp-plan" data-plan={p.key}>
                  <div className="flex flex-col gap-2">
                    <h3 className="lp-tile__title">{p.name}</h3>
                    {p.description ? <p className="lp-note !mt-0">{p.description}</p> : null}
                  </div>
                  <p className="lp-price">
                    <small>from</small>
                    <strong>{money(from)}</strong>
                    <small>a tiffin{to > from ? `, up to ${money(to)}` : ""}</small>
                  </p>
                  <div className="lp-plan__go">
                    <Link prefetch={false} href={`/subscribe?plan=${p.key}`} className="lp-cta">Start with this plan<ArrowRight aria-hidden className="size-4" strokeWidth={2.2} /></Link>
                  </div>
                  {(() => {
                    // Every meal size lives here: what is in it, its calories and its rate. Ten-odd rows read
                    // as a wall, so the first few show and the rest open in place (still in the HTML).
                    const row = (m: (typeof p.sizes)[number]) => (
                      <li key={m.publicId} id={sizeAnchor(m.key)} className="lp-list__row lp-size-row">
                        <span>
                          <strong className="flex flex-wrap items-center gap-2">{sized.has(m.key) ? <SizeLink href={sizePath(m.key)} anchor={sizeAnchor(m.key)} image={images[m.key]} className="underline-offset-4 hover:underline">{dashless(m.name)}</SizeLink> : dashless(m.name)}{m.trial ? <span className="lp-trial">Trial</span> : null}</strong>
                          <MealParts parts={m.components} look={look} />
                          <small>{m.kcalMin} to {m.kcalMax} kcal{m.proteinG != null ? ` · ${m.proteinG} g protein` : ""}</small>
                        </span>
                        <MealSizePrice meal={m} perTiffin priceClassName="text-base font-semibold text-foreground tabular-nums" />
                      </li>
                    );
                    const shown = p.sizes.slice(0, VISIBLE_SIZES), more = p.sizes.slice(VISIBLE_SIZES);
                    return (
                      <>
                        <ul className="lp-list">{shown.map(row)}</ul>
                        {more.length > 0 ? (
                          <details className="group">
                            <summary className="lp-textlink cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                              <span className="group-open:hidden">Show {more.length} more {more.length === 1 ? "size" : "sizes"}</span>
                              <span className="hidden group-open:inline">Show fewer sizes</span>
                              <ChevronDown aria-hidden className="size-4 transition-[rotate] duration-200 group-open:rotate-180 motion-reduce:transition-none" strokeWidth={2} />
                            </summary>
                            <ul className="lp-list mt-2">{more.map(row)}</ul>
                          </details>
                        ) : null}
                      </>
                    );
                  })()}
                </div>
              );
            })}
          </div>
        </section>
        </details>
      ) : null}

      {weeksOff.length > 0 ? (
        <section aria-labelledby="tg-weeks">
          <div className="lp-head lp-head--split">
            <h2 id="tg-weeks" className="lp-h2">Longer plans, lower <span className="c-accent">rate.</span></h2>
          </div>
          {/* A staircase: each longer plan takes more off every tiffin, read left to right. */}
          <ol className="lp-steps">
            {weeksOff.map((d) => (
              // Weeks first in the markup so the text (search snippets, screen readers) reads "4 weeks 7% off every
              // tiffin"; CSS order still draws it under the number. The {" "} keep the words apart in plain text.
              <li key={d.key} className="lp-tile lp-steps__step">
                <strong className="lp-steps__weeks">{d.label}</strong>{" "}
                <span className="lp-steps__off">{d.percent}%</span>{" "}
                <span className="lp-steps__label">off every tiffin </span>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      <section aria-labelledby="tg-band" className="lp-band">
        <h2 id="tg-band" className="lp-h2">Ready when <span className="c-accent">you are.</span></h2>
        <p className="lp-lede">You see the total in the plan builder before you pay.</p>
        <div className="lp-actions lp-actions--start">
          <BuildTiffinLink href="/subscribe" className="lp-cta">Build my tiffin<ArrowRight aria-hidden className="size-4" strokeWidth={2.2} /></BuildTiffinLink>
          {trial ? <Link prefetch={false} href={trial.href} className="lp-textlink">Try {trialLength(trial)} first<ArrowRight aria-hidden className="size-4" strokeWidth={2} /></Link> : null}
          <Link href="/menu" className="lp-textlink">This week&apos;s menu<ArrowRight aria-hidden className="size-4" strokeWidth={2} /></Link>
        </div>
      </section>
    </div>
      {reviews}
    </>
  );
}
