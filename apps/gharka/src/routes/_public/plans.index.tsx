import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Explore } from "../../components/catalog/explore";
import { PlanBadge } from "../../components/catalog/plan-badge";
import { kcalText, PlanSizes, TEXT_LINK } from "../../components/catalog/parts";
import { defaultSize } from "../../lib/portion-sizes/pick";
import { PlanPicture } from "../../components/catalog/pictures";
import { CARD, PAGE, SplitTitle } from "../../components/home/parts";
import type { PublicPlan } from "../../lib/catalog/public";
import { planListFn } from "../../lib/catalog/public.fns";
import { breadcrumbs, pageHead } from "../../lib/site";
import { getSiteUrls } from "../../lib/site.fns";

export const Route = createFileRoute("/_public/plans/")({
  loader: async () => {
    const [urls, plans] = await Promise.all([getSiteUrls(), planListFn()]);
    return { ...urls, plans };
  },
  staleTime: 60_000,
  head: ({ loaderData }) => {
    if (!loaderData) return {};
    const names = loaderData.plans.map((p) => p.name).join(", ");
    const head = pageHead({
      title: "Indian meal plans and sizes in Dubai - Gharka",
      description: `Home-style Indian meal plans delivered daily in Dubai${names ? `: ${names}` : ""}. Calories and price per day for every size.`,
      path: "/plans",
      publicUrl: loaderData.publicUrl,
    });
    return { ...head, scripts: [breadcrumbs(loaderData.publicUrl, [["Home", "/"], ["Meal plans", "/plans"]])] };
  },
  component: Plans,
});

const fullDayFrom = ({ sizes }: PublicPlan) => {
  const most = Math.max(...sizes.map((s) => s.meals.length));
  return Math.min(...sizes.filter((s) => s.meals.length === most).map((s) => s.priceAed));
};

/** What the recipes of the plan's default size add up to in a day with every meal; empty while it has none. */
const kcalOf = ({ sizes }: PublicPlan) => {
  const size = defaultSize(sizes);
  return size ? kcalText(size.kcal) : null;
};

function Plans() {
  const { plans } = Route.useLoaderData();
  return (
    <main className={cn(PAGE, "pb-16")}>
      <header className="max-w-3xl pt-6 lg:pt-12">
        <SplitTitle as="h1" lead="Meal plans" rest="in every size" />
        <p className="mt-3 type-body text-muted-foreground">Home-style Indian food delivered in Dubai. Pick a plan, a size and the meals you want.</p>
      </header>
      {!plans.length && <p className="pt-10 type-body">Plans are not open yet.</p>}
      {plans.length > 0 && (
        <nav aria-label="Choose a plan">
          <ul className="mt-8 grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
            {plans.map((p, i) => (
              <li key={p.key}>
                <a data-card href={`#${p.key}`} className={cn(CARD, "flex h-full flex-col items-center gap-1 rounded-2xl px-3 py-4 text-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:rounded-[1.75rem] sm:py-6")}>
                  <PlanPicture plan={p} eager={i < 2} className="mb-2 w-24 sm:w-32" />
                  <span className="type-title font-semibold">{p.name}</span>
                  <PlanBadge plan={p} />
                  <span className="type-caption text-muted-foreground tabular-nums">
                    {kcalOf(p) && <span className="block">{kcalOf(p)} kcal</span>}
                    {/* The same basis as the home page: the smallest size with every meal. */}
                    {p.sizes.length > 0 && <span className="block">all meals from AED {fullDayFrom(p)}</span>}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {plans.map((p, i) => (
        <section key={p.key} id={p.key} aria-label={`${p.name} meal plan`} className="mt-10 grid scroll-mt-4 gap-6 border-t border-ink/15 pt-8 lg:mt-16 lg:grid-cols-2 lg:items-center lg:gap-16 lg:pt-14">
          <div className={cn("grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-x-4 gap-y-3 lg:flex lg:flex-col lg:items-start lg:gap-4", i % 2 === 1 && "lg:order-2")}>
            <PlanPicture plan={p} className="w-22 lg:w-72" />
            <div className="grid justify-items-start gap-2">
              <PlanBadge plan={p} />
              <h2 className="type-h2 font-bold text-balance sm:type-h1">{p.name}</h2>
            </div>
            {p.description && <p className="col-span-2 max-w-md type-body-s text-muted-foreground lg:type-body">{p.description}</p>}
            <div className="col-span-2 flex flex-wrap items-center gap-x-5 gap-y-2">
              <Link data-cta to="/plan" search={{ plan: p.key }} className={cn(buttonVariants({ size: "lg" }), "h-12 rounded-full px-6")}>
                Build a {p.name} plan
              </Link>
              <Link to="/plans/$plan" params={{ plan: p.key }} className={cn(TEXT_LINK, "underline underline-offset-4")}>
                {p.name} dishes
              </Link>
            </div>
          </div>
          <div className={cn(CARD, "p-4 sm:p-7")}>
            <PlanSizes plan={p} />
          </div>
        </section>
      ))}
      <Explore here="/plans" className="pt-14" />
    </main>
  );
}
