import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { BuildTiffinLink } from "@/components/landing/build-tiffin-link";
import { IconTile } from "@/components/kit/icon-tile";
import { AirtightBoxGlyph, CalendarGlyph, FlameGlyph, FridgeGlyph, InsulatedBagGlyph } from "@/components/kit/glyphs";
import { DishRail } from "@/components/landing/health/dish-rail";
import { HeroFx } from "@/components/landing/health/hero-fx";
import { PhotoTrail } from "@/components/landing/health/photo-trail";
import { PrepLineRow } from "@/components/landing/health/prep-line";
import { WeekPrice } from "@/components/landing/health/week-price";
import type { HealthDish } from "@/lib/landing/health-dishes";

export const START = "/subscribe?mode=healthy";

/** Each word is its own span, so a line can rise or light up word by word (health.css). */
function Words({ text, className }: { text: string; className: string }) {
  return <>{text.split(" ").map((w, i) => <span key={i} className={className} style={{ "--i": i } as CSSProperties}>{w} </span>)}</>;
}

// Pen doodles, drawn in as their block lands. pathLength 1 lets one dash rule draw any of them.
const Doodle = ({ className, d, viewBox }: { className: string; d: string; viewBox: string }) => (
  <svg className={`hg-doodle ${className}`} viewBox={viewBox} fill="none" aria-hidden><path pathLength={1} d={d} /></svg>
);
const LOOP_ARROW = "M6 44c18-30 44-38 56-20 8 13-8 26-18 16-9-9 4-26 26-28 14-1 26 4 34 12m-2-18 4 19-19 2";
const SPROUT = "M30 118C28 86 32 60 44 34M44 34C22 36 10 24 8 6c20-2 34 8 36 28ZM40 62c14-18 32-22 48-14-6 18-24 26-48 14Z";
const SPARK = "M30 4v52M6 16l48 28M54 16 6 44";

// A die-cut sticker: twelve scallops round a disc.
const SCALLOP = `M100 8${Array.from({ length: 12 }, (_, i) => {
  const mid = ((i + 0.5) * 30 * Math.PI) / 180;
  const end = ((i + 1) * 30 * Math.PI) / 180;
  return `Q${(100 + 112 * Math.sin(mid)).toFixed(1)} ${(100 - 112 * Math.cos(mid)).toFixed(1)} ${(100 + 92 * Math.sin(end)).toFixed(1)} ${(100 - 92 * Math.cos(end)).toFixed(1)}`;
}).join("")}Z`;

function Sticker({ top, bottom }: { top: string; bottom: string }) {
  return (
    <span className="hg-sticker" aria-hidden>
      <svg viewBox="0 0 200 200"><path d={SCALLOP} /></svg>
      <span><strong>{top}</strong>{bottom}</span>
    </span>
  );
}

const SHOT = (slug: string) => `/landing/health/${slug}.webp`;

/** The opening: a full-width colour field, the offer set large, three facts, and one meal on its plate with photos fanned beside it.
 *  Two tapes cross behind the plate. */
export function HealthHero() {
  return (
    <section className="hg-hero" aria-labelledby="hg-hero-title">
      <HeroFx />
      <Sticker top="15 days" bottom="fresh in the fridge" />
      <Doodle className="hg-doodle--arrow" viewBox="0 0 110 60" d={LOOP_ARROW} />
      <Doodle className="hg-doodle--sprout" viewBox="0 0 96 124" d={SPROUT} />
      <div className="lp-wrap hg-hero__in">
        <h1 id="hg-hero-title" className="hg-hero__title">
          <span className="hg-script">Your whole week,</span>
          <span className="hg-hero__line"><Words className="hg-rise" text="cooked and counted." /></span>
        </h1>
        <ul className="hg-facts">
          <li><FlameGlyph />Macros on every box</li>
          <li><FridgeGlyph />Keeps 15 days</li>
          <li><CalendarGlyph />One or two deliveries a week</li>
        </ul>
        <BuildTiffinLink href={START} className="lp-cta hg-cta--ink">Start a plan<ArrowRight aria-hidden className="size-4" strokeWidth={2.2} /></BuildTiffinLink>
      </div>
      <div className="hg-hero__stage">
        <Ribbon className="hg-ribbon--a" />
        <Ribbon className="hg-ribbon--b" />
        <img className="hg-hero__side hg-hero__side--l2" src={SHOT("tuscan-salmon-pasta")} alt="" width={560} height={747} decoding="async" />
        <img className="hg-hero__side hg-hero__side--l1" src={SHOT("chicken-shawarma-bowl")} alt="" width={560} height={747} decoding="async" />
        <img className="hg-hero__side hg-hero__side--r1" src={SHOT("chicken-souvlaki-bowl")} alt="" width={560} height={747} decoding="async" />
        <img className="hg-hero__side hg-hero__side--r2" src={SHOT("three-cheese-orzo-cajun-shrimp")} alt="" width={560} height={747} decoding="async" />
        <img className="hg-hero__plate" src={SHOT("korean-chili-chicken")} alt="A Korean chili chicken bowl, ready to eat" width={560} height={747} decoding="async" />
      </div>
    </section>
  );
}

/** The opening of an inner page: the hero's colour field with the page's own headline. */
export function PageHero({ script, title, lede, children }: { script: string; title: string; lede?: string; children?: ReactNode }) {
  return (
    <section className="hg-hero hg-hero--page" aria-labelledby="hg-page-title">
      <HeroFx />
      <div className="lp-wrap hg-hero__in">
        <h1 id="hg-page-title" className="hg-hero__title">
          <span className="hg-script">{script}</span>
          <span className="hg-hero__line"><Words className="hg-rise" text={title} /></span>
        </h1>
        {lede ? <p className="hg-hero__lede">{lede}</p> : null}
        {children}
      </div>
    </section>
  );
}

/** What every meal comes with, whatever the plan. */
export function Included() {
  return (
    <section className="lp-section hg-reveal" aria-labelledby="hg-included">
      <div className="lp-wrap flex flex-col gap-10">
        <h2 id="hg-included" className="lp-h2 hg-center">In every <span className="c-accent">meal.</span></h2>
        <Features
          items={[
            { t: "Macros counted", d: "Calories, protein, carbs and fat are printed on the box.", glyph: <FlameGlyph /> },
            { t: "Airtight and insulated", d: "Sealed in the kitchen and delivered cold.", glyph: <AirtightBoxGlyph /> },
            { t: "15 days in the fridge", d: "Heat each meal when you want it.", glyph: <FridgeGlyph /> },
          ]}
        />
      </div>
    </section>
  );
}

const RIBBON = ["Macros counted", "Keeps 15 days", "Chef-made", "One or two deliveries a week", "Airtight and insulated"];

/** A tape of running words. The second copy only fills the loop, so it is hidden from readers. */
function Ribbon({ className }: { className: string }) {
  const run = (hidden: boolean) => (
    <ul aria-hidden={hidden || undefined}>
      {RIBBON.map((t) => <li key={t}>{t}<svg viewBox="0 0 60 60" fill="none" aria-hidden><path d={SPARK} /></svg></li>)}
    </ul>
  );
  return <div className={`hg-ribbon ${className}`} aria-hidden><div className="hg-ribbon__track">{run(true)}{run(true)}</div></div>;
}

/** The offer in one paragraph, lit word by word as it scrolls in. */
export function Statement() {
  return (
    <section className="lp-section hg-say" aria-label="What HealthGrab is">
      <div className="lp-wrap">
        <Doodle className="hg-doodle--leaf" viewBox="0 0 96 124" d={SPROUT} />
        <p className="hg-say__text"><Words className="hg-word" text="Chef-made meals cooked to a standard recipe, so the calories, protein, carbs and fat on the box are the numbers in the box. Pick your week, and it arrives in one or two deliveries." /></p>
        <Link href="/menu" className="lp-cta">Browse the menu<ArrowRight aria-hidden className="size-4" strokeWidth={2.2} /></Link>
      </div>
    </section>
  );
}

export function DishGrid({ dishes }: { dishes: HealthDish[] }) {
  return (
    <section className="lp-section hg-reveal" aria-labelledby="hg-dishes">
      <div className="lp-wrap flex flex-col gap-8">
        <header className="hg-head hg-center">
          <h2 id="hg-dishes" className="lp-h2">Chef-made, <span className="c-accent">macros counted.</span></h2>
        </header>
        {dishes.length > 0 ? (
          <>
            <DishRail dishes={dishes} />
            <div className="hg-more">
              <Link href="/menu" className="lp-textlink">See all {dishes.length} dishes<ArrowRight aria-hidden className="size-4" strokeWidth={2} /></Link>
            </div>
          </>
        ) : (
          <p className="lp-lede hg-center">The dishes are on their way. Check back shortly.</p>
        )}
      </div>
    </section>
  );
}

/** A full-width block: words on a colour half, a photo on the other, a sticker on the seam. */
function Split({ id, flip = false, tone, sticker, photo, alt, children }: { id: string; flip?: boolean; tone: "deep" | "bright"; sticker: [string, string]; photo: string; alt: string; children: ReactNode }) {
  return (
    <section className="hg-split" data-flip={flip || undefined} data-tone={tone} aria-labelledby={id}>
      <div className="hg-split__copy">{children}</div>
      <div className="hg-split__photo"><img src={photo} alt={alt} width={560} height={747} loading="lazy" decoding="async" /></div>
      <Sticker top={sticker[0]} bottom={sticker[1]} />
    </section>
  );
}

type Feature = { t: string; d: string; glyph: ReactNode };

function Features({ items }: { items: Feature[] }) {
  return (
    <ul className="hg-tiles">
      {items.map((s, i) => (
        <li key={s.t} style={{ "--i": i } as CSSProperties}>
          <IconTile glass size="xl" tint="emerald">{s.glyph}</IconTile>
          <div>
            <h3>{s.t}</h3>
            <p>{s.d}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

const STEPS = [
  { t: "Pick your meals", d: "Choose your dishes from each week's menu.", photo: "calabrian-chicken-rigatoni", alt: "Calabrian chili chicken rigatoni" },
  { t: "Get it delivered", d: "Your week arrives in one or two deliveries, sealed and cold.", photo: "chipotle-shrimp-power-bowl", alt: "Chipotle shrimp power bowls" },
  { t: "Heat and eat", d: "Each meal keeps 15 days in the fridge, so eat it when you want it.", photo: "rasta-pasta-cajun-salmon", alt: "Rasta pasta with Cajun salmon" },
];

export function HealthFlow() {
  return (
    <section className="lp-section hg-reveal" aria-labelledby="hg-flow">
      <div className="lp-wrap flex flex-col gap-10">
        <h2 id="hg-flow" className="lp-h2 hg-center">How it <span className="c-accent">works.</span></h2>
        <ol className="hg-steps">
          {STEPS.map((s, i) => (
            <li key={s.t} style={{ "--i": i } as CSSProperties}>
              <div className="hg-steps__photo"><img src={SHOT(s.photo)} alt={s.alt} width={560} height={747} loading="lazy" decoding="async" /></div>
              <h3>{i + 1}. {s.t}</h3>
              <p>{s.d}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

const DAYS = Array.from({ length: 15 }, (_, i) => i + 1);

export function Packed() {
  return (
    <>
      <Split id="hg-packed" tone="deep" sticker={["Airtight", "and insulated"]} photo={SHOT("butter-chicken-mac")} alt="Meals portioned into tubs on the prep line">
        <h2 id="hg-packed" className="hg-script">Packed to stay fresh</h2>
        <p className="hg-statement"><Words className="hg-word" text="Every meal comes in airtight, insulated packaging and keeps up to 15 days in the fridge." /></p>
        <p className="hg-split__lede">Your whole week stays fresh, so heat each meal when you want it.</p>
      </Split>
      <section className="lp-section hg-reveal" aria-label="How the packaging works">
        <div className="lp-wrap flex flex-col gap-10">
          {/* Fifteen days, lit one by one as the row scrolls in. Decorative: the block above says it. */}
          <ol className="hg-days" aria-hidden>{DAYS.map((n) => <li key={n} style={{ "--i": n } as CSSProperties}>{n}</li>)}</ol>
          <Features
            items={[
              { t: "Airtight seal", d: "Keeps air out and freshness in.", glyph: <AirtightBoxGlyph /> },
              { t: "Insulated delivery", d: "Your meals arrive cold.", glyph: <InsulatedBagGlyph /> },
              { t: "Fridge-ready, 15 days", d: "Stacks straight into the fridge, with nothing to repack.", glyph: <FridgeGlyph /> },
            ]}
          />
        </div>
      </section>
    </>
  );
}

// Twelve meals on the line. Chicken, salmon and shrimp only.
const LINE = [
  ["chicken-shawarma-bowl-b", "Chicken Shawarma Bowl"], ["tuscan-gnocchi-shrimp", "Tuscan Gnocchi with Shrimp"], ["bbq-chicken-mac", "Smoky BBQ Chicken Mac"],
  ["truffle-mushroom-orzo-garlic-shrimp", "Truffle Mushroom Orzo"], ["korean-chili-chicken-b", "Korean Chili Chicken"], ["tuscan-salmon-pasta", "Tuscan Salmon Pasta"],
  ["chicken-souvlaki-bowl", "Chicken Souvlaki Bowl"], ["chipotle-shrimp-power-bowl", "Chipotle Shrimp Power Bowl"], ["butter-chicken-mac", "Butter Chicken Mac"],
  ["rasta-pasta-cajun-salmon", "Rasta Pasta Cajun Salmon"], ["calabrian-chicken-rigatoni", "Calabrian Chicken Rigatoni"], ["three-cheese-orzo-cajun-shrimp", "3-Cheese Orzo and Shrimp"],
] as const;

/** The prep line: a row of photo cards that drifts by, and that the visitor can scroll or step through. */
export function PrepLine() {
  return (
    <section className="hg-fan" aria-labelledby="hg-fan-title">
      {/* The same drifting ground as the heroes, in CSS only: one GPU surface per page is enough. */}
      <div className="hg-fx" aria-hidden />
      <div className="lp-wrap">
        <h2 id="hg-fan-title" className="lp-h2 hg-center">Fresh off the <span className="c-accent">prep line.</span></h2>
      </div>
      <PrepLineRow items={LINE.map(([slug, name]) => ({ src: SHOT(slug), name }))} />
    </section>
  );
}

/** The closing call, on the hero's colour field. Moving the pointer over it leaves a trail of meal photos. */
export function Closing() {
  return (
    <section className="hg-closing" aria-labelledby="hg-closing-title">
      <HeroFx />
      <PhotoTrail photos={LINE.map(([slug]) => SHOT(slug))} />
      <div className="lp-wrap">
        <h2 id="hg-closing-title" className="hg-hero__line">A week of meals, cooked and counted for you.</h2>
        <BuildTiffinLink href={START} className="lp-cta hg-cta--ink">Start a plan<ArrowRight aria-hidden className="size-4" strokeWidth={2.2} /></BuildTiffinLink>
      </div>
    </section>
  );
}

/** `more` links to the pricing page; that page itself leaves it out. */
export function HealthPricing({ perMeal, weeks, money, more = false }: { perMeal: number | null; weeks: number[]; money: (n: number) => string; more?: boolean }) {
  return (
    <section className="lp-section hg-reveal" aria-labelledby="hg-pricing">
      <div className="lp-wrap">
        <div className="hg-price">
          <div className="hg-fx" aria-hidden />
          <div className="hg-price__copy">
            <h2 id="hg-pricing" className="lp-h2">One price <span className="c-accent">per meal.</span></h2>
            <p className="hg-price__lede">No tiers to decode. Pick how many meals a week, and the rate stays the same.</p>
            {more ? <Link href="/pricing" className="lp-textlink">Plans and prices<ArrowRight aria-hidden className="size-4" strokeWidth={2} /></Link> : null}
          </div>
          {perMeal != null ? (
            <div className="hg-price__card">
              <p className="hg-price__rate"><strong>{money(perMeal)}</strong><span>a meal</span></p>
              <WeekPrice options={weeks.map((n) => ({ meals: n, total: money(perMeal * n) }))} />
              <BuildTiffinLink href={START} className="lp-cta">Start a plan<ArrowRight aria-hidden className="size-4" strokeWidth={2.2} /></BuildTiffinLink>
            </div>
          ) : (
            <p className="hg-price__lede">Prices are on their way. Check back shortly.</p>
          )}
        </div>
      </div>
    </section>
  );
}
