import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { createFileRoute, getRouteApi } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { DISHES, FROM_PRICE, KITCHEN, LEDE, MEALS, PLANS, STATS, STEPS } from "../../components/home/content";
import { CARD, DishCard, Plate, PlanCard, SplitTitle } from "../../components/home/parts";
import { pageHead } from "../../lib/site";
import { getSiteUrls } from "../../lib/site.fns";

const layout = getRouteApi("/_public");

function Home() {
  const { appUrl } = layout.useLoaderData();
  const signup = new URL("/signup", appUrl).href;
  return (
    <main data-page="public-home" className="mx-auto flex w-full max-w-[84rem] flex-col gap-16 px-5 py-8 sm:px-8 lg:gap-24">
      <section className="grid items-center gap-8 lg:grid-cols-2">
        <div>
          <SplitTitle as="h1" stacked lead="Ghar ka khana," rest="delivered daily." className="type-display-m sm:type-display" />
          <p className="mt-6 max-w-md type-body text-muted-foreground">{LEDE}</p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
            <a href={signup} className={cn(buttonVariants({ size: "lg" }), "h-12 px-6")}>
              Build your plan
            </a>
            <a href="#menu" className={cn(buttonVariants({ variant: "ghost", size: "lg" }), "h-12 px-4")}>
              See this week’s menu <ArrowRight aria-hidden />
            </a>
          </div>
          <p className="mt-6 type-caption text-muted-foreground">{MEALS} · From AED {FROM_PRICE} a day</p>
        </div>
        <div className="relative mx-auto w-full max-w-lg rounded-t-full rounded-b-3xl bg-cream/60 px-2 pt-16 pb-2">
          <Plate className="w-full shadow-lg" />
          <p className={cn(CARD, "absolute right-0 bottom-6 px-4 py-3")}>
            <span className="block type-label font-semibold">Balanced plan</span>
            <span className="type-caption text-muted-foreground">From AED {PLANS[0].price} a day</span>
          </p>
        </div>
      </section>

      <dl className={cn(CARD, "grid grid-cols-2 gap-6 p-6 lg:grid-cols-4 lg:p-10")}>
        {STATS.map((stat) => (
          <div key={stat.label} className="flex flex-col-reverse">
            <dt className="type-body-s text-muted-foreground">{stat.label}</dt>
            <dd className="type-h3 font-bold text-brand sm:type-h2">{stat.value}</dd>
          </div>
        ))}
      </dl>

      <section id="plans" className="scroll-mt-6">
        <SplitTitle lead="Four plans." rest="One kitchen." />
        <ul className="mt-6 grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
          {PLANS.map((plan) => (
            <PlanCard key={plan.name} plan={plan} href={signup} />
          ))}
        </ul>
        <ol className={cn(CARD, "mt-10 grid gap-6 p-6 md:grid-cols-3 lg:p-10")}>
          {STEPS.map((step, i) => (
            <li key={step.title}>
              <span aria-hidden className="type-overline font-semibold text-brand">0{i + 1}</span>
              <h3 className="mt-2 type-title font-semibold">{step.title}</h3>
              <p className="mt-2 type-body-s text-muted-foreground">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="grid items-center gap-6 lg:grid-cols-2 lg:gap-16">
        {/* shortcut: empty block for the kitchen photo, until it is exported from Figma. */}
        <div aria-hidden className="aspect-[3/2] rounded-3xl bg-cream" />
        <div>
          <p className="type-overline font-semibold text-nonveg">From our kitchen</p>
          <SplitTitle stacked lead="Cooked the way" rest="it’s cooked at home." className="mt-3 type-h2 sm:type-h1" />
          <p className="mt-5 max-w-lg type-body text-muted-foreground">{KITCHEN}</p>
        </div>
      </section>

      <section id="menu" className="scroll-mt-6">
        <SplitTitle lead="On the menu" rest="this week" />
        <ul className="mt-6 grid gap-3 lg:grid-cols-4 lg:gap-6">
          {DISHES.map((dish) => (
            <DishCard key={dish.name} dish={dish} />
          ))}
        </ul>
      </section>

      <figure className="text-center">
        <blockquote className="type-h2 font-light text-balance sm:type-h1">“Food from home, wherever home is now.”</blockquote>
        <figcaption className="mt-4 type-overline font-semibold text-muted-foreground">Ghar ka khana · Our promise</figcaption>
      </figure>

      <section className="flex items-center justify-between gap-8 rounded-3xl bg-brand px-6 py-8 text-cream lg:px-16 lg:py-12">
        <div>
          <h2 className="type-h2 font-bold text-cream sm:type-h1">Ready when you are.</h2>
          <p className="mt-3 type-body">{MEALS}, from AED {FROM_PRICE}.</p>
          <a href={signup} className={cn(buttonVariants({ size: "lg" }), "mt-6 h-12 bg-cream px-6 text-ink hover:bg-cream/90")}>
            Build your plan
          </a>
        </div>
        <Plate className="hidden w-72 shadow-lg md:block" />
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
