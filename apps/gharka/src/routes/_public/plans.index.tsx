import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Explore } from "../../components/catalog/explore";
import { SizeTable, TEXT_LINK } from "../../components/catalog/parts";
import { PlanPicture } from "../../components/catalog/pictures";
import { CARD, PAGE, SplitTitle } from "../../components/home/parts";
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

function Plans() {
  const { plans } = Route.useLoaderData();
  return (
    <main className={cn(PAGE, "pb-16")}>
      <header className="max-w-3xl pt-6 lg:pt-12">
        <SplitTitle as="h1" lead="Meal plans" rest="in every size" />
        <p className="mt-3 type-body text-muted-foreground">Home-style Indian food delivered in Dubai. Pick a plan, a size and the meals you want.</p>
      </header>
      {!plans.length && <p className="pt-10 type-body">Plans are not open yet.</p>}
      <ul className="mt-8 grid gap-6 xl:grid-cols-2">
        {plans.map((p) => (
          <li key={p.key} className={cn(CARD, "flex flex-col gap-4 overflow-hidden p-5 sm:p-7")}>
            <div className="-mx-5 -mt-5 flex justify-center bg-secondary py-7 sm:-mx-7 sm:-mt-7">
              <PlanPicture plan={p} className="w-44 sm:w-52" />
            </div>
            <div>
              <h2 className="type-h2 font-bold">{p.name}</h2>
              {p.description && <p className="mt-2 type-body-s text-muted-foreground">{p.description}</p>}
            </div>
            <SizeTable plan={p} caption={`${p.name} sizes and prices`} />
            <div className="mt-auto flex flex-wrap items-center gap-x-5 gap-y-2 pt-2">
              <Link to="/plan" search={{ plan: p.key }} className={cn(buttonVariants({ size: "lg" }), "h-12 rounded-full px-6")}>
                Build a {p.name} plan
              </Link>
              <Link to="/plans/$plan" params={{ plan: p.key }} className={TEXT_LINK}>
                {p.name} dishes
              </Link>
            </div>
          </li>
        ))}
      </ul>
      <Explore here="/plans" className="pt-14" />
    </main>
  );
}
