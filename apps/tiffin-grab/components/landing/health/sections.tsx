import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { BuildTiffinLink } from "@/components/landing/build-tiffin-link";
import { IconTile } from "@/components/kit/icon-tile";
import { AirtightBoxGlyph, CalendarGlyph, DrumstickGlyph, DropGlyph, FlameGlyph, FridgeGlyph, InsulatedBagGlyph, PauseGlyph, PinGlyph, WheatGlyph } from "@/components/kit/glyphs";
import type { HealthDish } from "@/lib/landing/health-dishes";

const START = "/subscribe?mode=healthy";
/** The home page shows this many dishes; /menu has the rest. */
const DISHES_SHOWN = 6;

type Macros = NonNullable<HealthDish["macros"]>;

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

/** Where a dish's calories come from: protein and carbs at 4 kcal a gram, fat at 9. */
function MacroBar({ m }: { m: Macros }) {
  const parts = [["protein", m.protein * 4], ["carbs", m.carbs * 4], ["fat", m.fat * 9]] as const;
  const total = parts.reduce((s, [, v]) => s + v, 0) || 1;
  return (
    <span className="hg-bar" role="img" aria-label={parts.map(([k, v]) => `${Math.round((v / total) * 100)}% of calories from ${k}`).join(", ")}>
      {parts.map(([k, v]) => <span key={k} data-macro={k} style={{ flexGrow: v }} />)}
    </span>
  );
}

const MACROS = [
  { key: "kcal", label: "kcal", unit: "", Glyph: FlameGlyph },
  { key: "protein", label: "protein", unit: "g", Glyph: DrumstickGlyph },
  { key: "carbs", label: "carbs", unit: "g", Glyph: WheatGlyph },
  { key: "fat", label: "fat", unit: "g", Glyph: DropGlyph },
] as const;

function MacroChips({ m }: { m: Macros }) {
  return (
    <dl className="hg-macros">
      {MACROS.map(({ key, label, unit, Glyph }) => (
        <div key={key} data-macro={key}>
          <dt><Glyph />{label}</dt>
          <dd>{m[key]}{unit}</dd>
        </div>
      ))}
    </dl>
  );
}

/** One sealed box as its lid label: the dish, its calories and where they come from. */
function Lid({ dish, i }: { dish: HealthDish & { macros: Macros }; i: number }) {
  return (
    <li className="hg-lid" style={{ "--i": i } as CSSProperties}>
      <div className="hg-lid__top">
        <strong>{dish.name}</strong>
        <span className="hg-lid__kcal">{dish.macros.kcal}<small>kcal</small></span>
      </div>
      <MacroBar m={dish.macros} />
      <p className="hg-lid__split">
        <span>{dish.macros.protein}g protein</span>
        <span>{dish.macros.carbs}g carbs</span>
        <span>{dish.macros.fat}g fat</span>
      </p>
    </li>
  );
}

/** The page's opening: the offer on the left, and the week as it sits in a fridge on the right (three real dishes as box lids). */
export function HealthHero({ dishes, perMeal, money }: { dishes: HealthDish[]; perMeal: number | null; money: (n: number) => string }) {
  const lids = dishes.filter((d): d is HealthDish & { macros: Macros } => d.macros != null).slice(0, 3);
  return (
    <section className="lp-wrap hg-hero" aria-labelledby="hg-hero-title">
      <div className="hg-hero__copy">
        <h1 id="hg-hero-title" className="lp-display hg-hero__title">A week of meals, cooked and <span className="c-accent">counted.</span></h1>
        <p className="lp-lede">Chef-made meals with the macros on every box. One or two deliveries cover your whole week.</p>
        <div className="lp-actions lp-actions--start">
          <BuildTiffinLink href={START} className="lp-cta">Start a plan<ArrowRight aria-hidden className="size-4" strokeWidth={2.2} /></BuildTiffinLink>
          <Link href="/menu" className="lp-textlink">See this week&apos;s menu<ArrowRight aria-hidden className="size-4" strokeWidth={2} /></Link>
        </div>
        <ul className="hg-facts">
          {perMeal != null ? <li><strong>{money(perMeal)}</strong> a meal</li> : null}
          <li><strong>15 days</strong> fresh in the fridge</li>
        </ul>
      </div>
      {lids.length > 0 ? (
        <div className="hg-stack">
          <p className="hg-stack__tag"><IconTile glass tint="emerald"><CalendarGlyph /></IconTile>One or two deliveries a week</p>
          <ul className="hg-stack__lids" aria-label="Three meals from the menu">
            {lids.map((d, i) => <Lid key={d.id} dish={d} i={i} />)}
          </ul>
          <p className="hg-stack__tag hg-stack__tag--end"><IconTile glass tint="citrus"><FridgeGlyph /></IconTile>Keeps 15 days in the fridge</p>
        </div>
      ) : null}
    </section>
  );
}

function TileRow({ items }: { items: { t: string; d: string; tint: "emerald" | "citrus"; glyph: ReactNode }[] }) {
  return (
    <ul className="hg-tiles">
      {items.map((s) => (
        <li key={s.t}>
          <IconTile glass size="xl" tint={s.tint}>{s.glyph}</IconTile>
          <div>
            <h3>{s.t}</h3>
            <p>{s.d}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function HealthFlow() {
  return (
    <section className="lp-section" aria-labelledby="hg-flow">
      <div className="lp-wrap flex flex-col gap-8">
        <h2 id="hg-flow" className="lp-h2">Fewer deliveries. A whole <span className="c-accent">week.</span></h2>
        <TileRow
          items={[
            { t: "Once or twice a week", d: "Your week of meals arrives in one or two deliveries, not one a day.", tint: "emerald", glyph: <CalendarGlyph /> },
            { t: "Pause a week", d: "Away? Hold a delivery from your account before its cutoff.", tint: "citrus", glyph: <PauseGlyph /> },
            { t: "To your door", d: "Check your postal code to see your delivery window.", tint: "emerald", glyph: <PinGlyph /> },
          ]}
        />
      </div>
    </section>
  );
}

function DishCard({ dish }: { dish: HealthDish }) {
  const m = dish.macros;
  return (
    <li className="lp-tile hg-dish">
      <h3 className="lp-tile__title">{dish.name}</h3>
      {dish.blurb ? <p className="lp-note !mt-0">{dish.blurb}</p> : null}
      {m ? (
        <div className="hg-dish__macros">
          <MacroBar m={m} />
          <MacroChips m={m} />
        </div>
      ) : null}
      {dish.allergens.length > 0 ? <p className="hg-allergens"><span>Contains</span> {dish.allergens.join(", ")}</p> : null}
    </li>
  );
}

export function DishGrid({ dishes }: { dishes: HealthDish[] }) {
  const shown = dishes.slice(0, DISHES_SHOWN);
  return (
    <section className="lp-section" aria-labelledby="hg-dishes">
      <div className="lp-wrap flex flex-col gap-8">
        <SectionHead
          id="hg-dishes"
          kicker="The menu"
          title={<>Chef-made, macros <span className="c-accent">counted.</span></>}
          lede="Every dish is cooked to a standard recipe, so the numbers on the card are the numbers in the box."
        />
        {shown.length > 0 ? (
          <>
            <ul className="hg-dishes">{shown.map((d) => <DishCard key={d.id} dish={d} />)}</ul>
            <div className="hg-more">
              <Link href="/menu" className="lp-cta hg-cta--quiet">See the full menu<ArrowRight aria-hidden className="size-4" strokeWidth={2.2} /></Link>
              {dishes.length > shown.length ? <span className="lp-note !mt-0">{dishes.length} dishes in the kitchen&apos;s rotation.</span> : null}
            </div>
          </>
        ) : (
          <p className="lp-lede">The dishes are on their way. Check back shortly.</p>
        )}
      </div>
    </section>
  );
}

/** Each word is its own span so the statement can light up word by word as it scrolls in (health.css). */
function Words({ text }: { text: string }) {
  return <>{text.split(" ").map((w, i) => <span key={i} className="hg-word" style={{ "--i": i } as CSSProperties}>{w} </span>)}</>;
}

export function Packed() {
  return (
    <section className="lp-section" aria-labelledby="hg-packed">
      <div className="lp-wrap">
        <div className="hg-slab">
          <div className="hg-slab__copy">
            <h2 id="hg-packed" className="lp-kicker">Packed to stay fresh</h2>
            <p className="hg-statement"><Words text="Every meal comes in airtight, insulated packaging and keeps up to 15 days in the fridge." /></p>
            <p className="hg-slab__lede">Your whole week stays fresh, so heat each meal when you want it.</p>
          </div>
          <TileRow
            items={[
              { t: "Airtight seal", d: "Keeps air out and freshness in.", tint: "emerald", glyph: <AirtightBoxGlyph /> },
              { t: "Insulated delivery", d: "Your meals arrive cold.", tint: "citrus", glyph: <InsulatedBagGlyph /> },
              { t: "Fridge-ready, 15 days", d: "Stacks straight into the fridge, with nothing to repack.", tint: "emerald", glyph: <FridgeGlyph /> },
            ]}
          />
        </div>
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
              <p className="lp-note !mt-0">Sealed airtight to keep 15 days in the fridge.</p>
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
