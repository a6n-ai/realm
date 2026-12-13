import { Explore } from "../../components/catalog/explore";
import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { createFileRoute, getRouteApi, Link } from "@tanstack/react-router";
import { OfferCards, PromoSticker } from "../../components/site/promos";
import { ArrowRight } from "lucide-react";
import { DISHES, FROM_PRICE, HERO_CHIP, KITCHEN, LEDE, MEALS, PLANS, STATS, STEPS } from "../../components/home/content";
import { Chillies, Coriander, CurryLeaf, CurrySprig, Steam } from "../../components/home/garnish";
import { CARD, DishCard, PAGE, Plate, PlanCard, SplitTitle } from "../../components/home/parts";
import { useScrollReveals } from "../../components/home/reveals";
import { avifOf, Photo } from "../../components/photo";
import { ReferBand } from "../../components/refer/parts";
import heroThali from "../../assets/home/hero-thali.webp";
import heroThaliPhone from "../../assets/home/hero-thali-640.webp";
import heroThaliSmall from "../../assets/home/hero-thali-720.webp";
import kitchenTadka from "../../assets/home/kitchen-tadka.webp";
import kitchenTadkaSmall from "../../assets/home/kitchen-tadka-720.webp";
import motifArch from "../../assets/home/motif-arch.svg";
import motifWindow from "../../assets/home/motif-window.svg";
import plateCta from "../../assets/home/plate-cta.webp";
import { publicPlansFn } from "../../lib/kitchen/public.fns";
import { offeredPlans } from "../../lib/plan-builder";
import { pageHead } from "../../lib/site";
import { getSiteUrls } from "../../lib/site.fns";

const PLAN_COUNT = ["One plan.", "Two plans.", "Three plans.", "Four plans."];
const HERO_SIZES = "(min-width: 1024px) 520px, min(80vw, 360px)";
const HERO_SRCSET = `${heroThaliPhone} 640w, ${heroThaliSmall} 720w, ${heroThali} 1056w`;
// Preload what <Photo> will pick: the AVIF set, or the WebP one if a twin file is ever missing.
const HERO_AVIF = avifOf(HERO_SRCSET);
const HERO_PRELOAD = HERO_AVIF
  ? { type: "image/avif", href: avifOf(heroThali), imageSrcSet: HERO_AVIF }
  : { href: heroThali, imageSrcSet: HERO_SRCSET };

const publicRoute = getRouteApi("/_public");

function Home() {
  const { promos } = publicRoute.useLoaderData();
  const main = useScrollReveals();
  const plans = offeredPlans(PLANS, Route.useLoaderData().planKeys);
  return (
    <main ref={main} data-page="public-home" className={cn(PAGE, "flex flex-col pb-4")}>
      {/* Mobile order is copy, art, caption; from lg the art takes the second column. */}
      <section className="grid pt-6 pb-10 lg:grid-cols-2 lg:grid-rows-[1fr_auto_auto_1fr] lg:gap-x-8 lg:pb-14 xl:gap-x-20">
        <div className="flex flex-col items-start gap-7 lg:row-start-2">
          <SplitTitle as="h1" stacked lead="Ghar ka khana," rest="delivered daily." className="type-display-m sm:type-display" />
          <p className="max-w-md type-body text-muted-foreground">{LEDE}</p>
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:items-center">
            <Link to="/plan" data-cta className={cn(buttonVariants({ size: "lg" }), "h-12 rounded-full px-6")}>
              Build your plan
            </Link>
            <Link to="/menu" data-arrow className={cn(buttonVariants({ variant: "ghost", size: "lg" }), "h-12 px-4 max-sm:hidden")}>
              See this week’s menu <ArrowRight aria-hidden />
            </Link>
          </div>
        </div>
        {/* Positions are Figma's 600x620 hero art, as percentages. */}
        <div className="relative mt-8 aspect-[600/620] w-full max-w-md justify-self-center lg:max-w-150 lg:col-start-2 lg:row-span-4 lg:row-start-1 lg:mt-0 lg:self-center">
          <div aria-hidden className="absolute top-[1.6%] left-[13.3%] h-[96.8%] w-[73.3%] rounded-t-[14rem] rounded-b-[2rem] bg-cream" />
          <Steam className="absolute top-[3.5%] left-[46%] w-[8.1%] h-auto aspect-[48.75/120]" />
          <Plate eager src={heroThali} srcSet={HERO_SRCSET} sizes={HERO_SIZES} className="absolute top-[21.9%] left-[10%] w-4/5 before:absolute before:inset-[1.5%] before:rounded-full before:bg-brass" />
          <CurrySprig style={{ animationDelay: "0ms" }} className="absolute top-[14.2%] left-[76.6%] w-[16%] h-auto rotate-28" />
          <Coriander style={{ animationDelay: "60ms" }} className="absolute top-[71.6%] left-[3.8%] w-[20%] h-auto -rotate-18" />
          <CurryLeaf style={{ animationDelay: "120ms" }} className="absolute top-[18.9%] left-[9.2%] w-[12.3%] h-auto -rotate-40" />
          <Chillies style={{ animationDelay: "180ms" }} className="absolute top-[62%] left-[82%] w-[16%] h-auto rotate-12" />
          {promos.sticker ? <PromoSticker promo={promos.sticker} className="absolute top-[4%] right-[2%] z-10" /> : null}
          <p data-garnish style={{ animationDelay: "340ms" }} className={cn(CARD, "absolute right-[6%] bottom-[2%] rounded-2xl px-4 py-3")}>
            <span className="block type-label font-semibold">{HERO_CHIP.title}</span>
            <span className="type-caption text-muted-foreground">{HERO_CHIP.note}</span>
          </p>
        </div>
        <p className="mt-5 type-caption text-muted-foreground lg:row-start-3 lg:mt-7">
          {MEALS} · From AED {FROM_PRICE} a day
        </p>
      </section>

      <dl className={cn(CARD, "grid grid-cols-2 gap-6 p-6 lg:grid-cols-4 lg:gap-8 lg:px-12 lg:py-8")}>
        {STATS.map((stat) => (
          <div key={stat.label} className="flex flex-col-reverse justify-end">
            <dt className="type-body-s text-muted-foreground">{stat.label}</dt>
            <dd className="type-h3 font-bold text-brand sm:type-h2">{stat.value}</dd>
          </div>
        ))}
      </dl>

      <OfferCards promos={promos.sections} />

      <section id="plans" className="scroll-mt-6 pt-14 lg:pt-22">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <SplitTitle lead={PLAN_COUNT[plans.length - 1]} rest="One kitchen." />
          <Link to="/plans" data-arrow className="inline-flex min-h-11 items-center gap-2 type-label font-medium hover:text-brand">
            Sizes and prices <ArrowRight aria-hidden className="size-4" />
          </Link>
        </div>
        <ul data-reveal="plates" className="mt-2 grid grid-cols-2 gap-x-3 gap-y-3 sm:gap-x-6 sm:gap-y-4 lg:grid-cols-4">
          {plans.map((plan) => (
            <PlanCard key={plan.name} plan={plan} />
          ))}
        </ul>
        <ol data-reveal="steps" className={cn(CARD, "mt-14 grid gap-6 p-6 md:grid-cols-3 lg:gap-10 lg:p-10")}>
          {STEPS.map((step, i) => (
            <li key={step.title}>
              <span aria-hidden className="type-overline font-semibold text-brand">0{i + 1}</span>
              <h3 className="mt-2 type-title font-semibold">{step.title}</h3>
              <p className="mt-2 type-body-s text-muted-foreground">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="grid items-center gap-6 pt-14 lg:grid-cols-2 lg:gap-18 lg:pt-24">
        <Photo src={kitchenTadka} srcSet={`${kitchenTadkaSmall} 720w, ${kitchenTadka} 1408w`} sizes="(min-width: 768px) 620px, 90vw" alt="A pot of dal being tempered on the stove" loading="lazy" className="aspect-[620/416] w-full rounded-[1.75rem] object-cover" />
        <div>
          <p className="type-overline font-semibold text-nonveg">From our kitchen</p>
          <SplitTitle stacked lead="Cooked the way" rest="it’s cooked at home." className="mt-3 type-h2 sm:type-h1" />
          <p className="mt-5 max-w-lg type-body text-muted-foreground">{KITCHEN}</p>
          <Link to="/about" data-arrow className="mt-5 inline-flex min-h-11 items-center gap-2 type-label font-medium hover:text-brand">
            Our story <ArrowRight aria-hidden className="size-4" />
          </Link>
        </div>
      </section>

      <section id="menu" className="scroll-mt-6 pt-14 lg:pt-24">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <SplitTitle lead="On the menu" rest="this week" />
          <div className="ml-auto flex gap-6">
            <Link to="/dishes" data-arrow className="inline-flex min-h-11 items-center gap-2 type-label font-medium hover:text-brand">
              Every dish <ArrowRight aria-hidden className="size-4" />
            </Link>
            <Link to="/menu" data-arrow className="inline-flex min-h-11 items-center gap-2 type-label font-medium hover:text-brand">
              Full menu <ArrowRight aria-hidden className="size-4" />
            </Link>
          </div>
        </div>
        <ul data-reveal="dishes" className="mt-2 grid grid-cols-2 gap-x-3 gap-y-3 lg:grid-cols-4 lg:gap-6">
          {DISHES.map((dish) => (
            <DishCard key={dish.name} dish={dish} />
          ))}
        </ul>
      </section>

      <Explore className="pt-14 lg:pt-24" />

      <ReferBand />

      <figure className="py-14 text-center lg:py-26">
        <blockquote className="type-h2 font-light text-balance sm:type-h1">“Food from home, wherever home is now.”</blockquote>
        <figcaption className="mt-4 type-overline font-semibold text-muted-foreground">Ghar ka khana · Our promise</figcaption>
      </figure>

      <section className="relative flex items-center justify-between gap-8 overflow-hidden rounded-[2rem] bg-brand px-6 py-8 text-cream lg:h-93 lg:px-18">
        {/* Figma's motifs, positioned in the 1280x372 panel. */}
        <img src={motifArch} alt="" aria-hidden className="absolute top-[32%] left-[44%] w-[25.4%] max-md:hidden" />
        <img src={motifWindow} alt="" aria-hidden className="absolute -top-[16%] left-[79%] w-[18%] max-md:hidden" />
        <div className="relative">
          <h2 className="type-h2 font-bold text-cream sm:type-h1">Ready when you are.</h2>
          <p className="mt-3 type-body">
            {MEALS}, from AED {FROM_PRICE}.
          </p>
          <Link to="/plan" data-cta className={cn(buttonVariants({ size: "lg" }), "mt-6 h-12 rounded-full bg-cream px-6 text-ink hover:bg-cream/90")}>
            Build your plan
          </Link>
        </div>
        <div data-reveal="turn" className="relative hidden md:block">
          <Plate src={plateCta} className="w-75" />
        </div>
      </section>
    </main>
  );
}

export const Route = createFileRoute("/_public/")({
  loader: async () => {
    // An unreadable plan list must not take the home page down: offeredPlans([]) keeps the written-in plans.
    const [urls, rows] = await Promise.all([getSiteUrls(), publicPlansFn().catch(() => [])]);
    return { ...urls, planKeys: rows.map((r) => r.key) };
  },
  staleTime: Infinity,
  head: ({ loaderData }) => {
    if (!loaderData) return {};
    const head = pageHead({
          title: "Gharka - ghar ka khana, delivered daily",
          description: LEDE,
          path: "/",
          publicUrl: loaderData.publicUrl,
        });
    // The thali is the largest thing on the first screen: fetch it alongside the stylesheet, not after it.
    return { ...head, links: [...head.links, { rel: "preload", as: "image", ...HERO_PRELOAD, imageSizes: HERO_SIZES, fetchPriority: "high" as const }] };
  },
  component: Home,
});
