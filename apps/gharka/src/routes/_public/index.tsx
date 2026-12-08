import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { createFileRoute, getRouteApi } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { DISHES, FROM_PRICE, KITCHEN, LEDE, MEALS, PLANS, STATS, STEPS } from "../../components/home/content";
import { CARD, DishCard, PAGE, Plate, PlanCard, SplitTitle } from "../../components/home/parts";
import { pageHead } from "../../lib/site";
import { getSiteUrls } from "../../lib/site.fns";

const layout = getRouteApi("/_public");

function Home() {
  const { appUrl } = layout.useLoaderData();
  const signup = new URL("/signup", appUrl).href;
  return (
    <main data-page="public-home" className={cn(PAGE, "flex flex-col pb-4")}>
      {/* Mobile order is copy, art, caption; from lg the art takes the second column. */}
      <section className="grid pt-6 pb-10 lg:grid-cols-2 lg:grid-rows-[1fr_auto_auto_1fr] lg:gap-x-8 lg:pb-14 xl:gap-x-20">
        <div className="flex flex-col items-start gap-7 lg:row-start-2">
          <SplitTitle as="h1" stacked lead="Ghar ka khana," rest="delivered daily." className="type-display-m sm:type-display" />
          <p className="max-w-md type-body text-muted-foreground">{LEDE}</p>
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:items-center">
            <a href={signup} className={cn(buttonVariants({ size: "lg" }), "h-12 px-6")}>
              Build your plan
            </a>
            <a href="#menu" className={cn(buttonVariants({ variant: "ghost", size: "lg" }), "h-12 px-4 max-sm:hidden")}>
              See this week’s menu <ArrowRight aria-hidden />
            </a>
          </div>
        </div>
        {/* Positions are Figma's 600x620 hero art, as percentages. */}
        <div className="relative mt-8 aspect-[600/620] w-full max-w-md justify-self-center lg:max-w-150 lg:col-start-2 lg:row-span-4 lg:row-start-1 lg:mt-0 lg:self-center">
          <div aria-hidden className="absolute top-[1.6%] left-[13.3%] h-[96.8%] w-[73.3%] rounded-t-[14rem] rounded-b-[2rem] bg-cream" />
          <Plate className="absolute top-[21.9%] left-[10%] w-4/5" />
          <p className={cn(CARD, "absolute right-[6%] bottom-[2%] rounded-2xl px-4 py-3")}>
            <span className="block type-label font-semibold">Balanced plan</span>
            <span className="type-caption text-muted-foreground">From AED {PLANS[0].price} a day</span>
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

      <section id="plans" className="scroll-mt-6 pt-14 lg:pt-22">
        <SplitTitle lead="Four plans." rest="One kitchen." />
        <ul className="mt-2 grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
          {PLANS.map((plan) => (
            <PlanCard key={plan.name} plan={plan} href={signup} />
          ))}
        </ul>
        <ol className={cn(CARD, "mt-14 grid gap-6 p-6 md:grid-cols-3 lg:gap-10 lg:p-10")}>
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
        {/* shortcut: empty block for the kitchen photo, until it is exported from Figma. */}
        <div aria-hidden className="aspect-[620/416] rounded-[1.75rem] bg-cream" />
        <div>
          <p className="type-overline font-semibold text-nonveg">From our kitchen</p>
          <SplitTitle stacked lead="Cooked the way" rest="it’s cooked at home." className="mt-3 type-h2 sm:type-h1" />
          <p className="mt-5 max-w-lg type-body text-muted-foreground">{KITCHEN}</p>
        </div>
      </section>

      <section id="menu" className="scroll-mt-6 pt-14 lg:pt-24">
        <SplitTitle lead="On the menu" rest="this week" />
        <ul className="mt-4 grid gap-3 lg:mt-2 lg:grid-cols-4 lg:gap-6">
          {DISHES.map((dish) => (
            <DishCard key={dish.name} dish={dish} />
          ))}
        </ul>
      </section>

      <figure className="py-14 text-center lg:py-26">
        <blockquote className="type-h2 font-light text-balance sm:type-h1">“Food from home, wherever home is now.”</blockquote>
        <figcaption className="mt-4 type-overline font-semibold text-muted-foreground">Ghar ka khana · Our promise</figcaption>
      </figure>

      <section className="relative flex items-center justify-between gap-8 overflow-hidden rounded-[2rem] bg-brand px-6 py-8 text-cream lg:h-93 lg:px-18">
        <div aria-hidden className="absolute bottom-0 left-[60%] h-2/3 w-1/2 rounded-t-full bg-cream/10 md:left-[44%] md:w-1/4">
          <div className="absolute bottom-0 left-[37.5%] h-[45%] w-1/4 rounded-t-full bg-brand" />
        </div>
        <div className="relative">
          <h2 className="type-h2 font-bold text-cream sm:type-h1">Ready when you are.</h2>
          <p className="mt-3 type-body">
            {MEALS}, from AED {FROM_PRICE}.
          </p>
          <a href={signup} className={cn(buttonVariants({ size: "lg" }), "mt-6 h-12 bg-cream px-6 text-ink hover:bg-cream/90")}>
            Build your plan
          </a>
        </div>
        <Plate className="relative hidden w-75 md:block" />
      </section>
    </main>
  );
}

export const Route = createFileRoute("/_public/")({
  loader: () => getSiteUrls(),
  staleTime: Infinity,
  head: ({ loaderData }) =>
    loaderData
      ? pageHead({
          title: "Gharka - ghar ka khana, delivered daily",
          description: LEDE,
          path: "/",
          publicUrl: loaderData.publicUrl,
        })
      : {},
  component: Home,
});
