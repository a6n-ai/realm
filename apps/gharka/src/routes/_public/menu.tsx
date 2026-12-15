import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Explore } from "../../components/catalog/explore";
import { loadWeekMenu, WeekMenu } from "../../components/catalog/week-menu";
import { FROM_PRICE, MEALS } from "../../components/home/content";
import { SplitTitle } from "../../components/home/parts";
import { pageHead } from "../../lib/site";
import { getSiteUrls } from "../../lib/site.fns";

const DESCRIPTION = "This week’s Ghar Ka menu: four choices at each of five meals, cooked fresh every morning.";

function Menu() {
  const week = Route.useLoaderData();

  return (
    <main data-page="public-menu" className="mx-auto flex w-full max-w-[90rem] flex-col gap-9 px-5 pt-6 pb-16 sm:px-8 xl:px-20">
      <SplitTitle as="h1" inline lead="This week’s" rest="menu" />
      <WeekMenu {...week} />
      <Explore here="/menu" />
      <section className="flex flex-col items-start justify-between gap-5 rounded-[1.75rem] bg-brand px-6 py-8 sm:flex-row sm:items-center sm:px-10">
        <div className="flex flex-col gap-1">
          <h2 className="type-h3 font-semibold text-cream">Hungry yet?</h2>
          <p className="type-body-s text-on-dark-soft">
            {MEALS}, from AED {FROM_PRICE}.
          </p>
        </div>
        <Link to="/plan" className={cn(buttonVariants({ size: "lg" }), "h-12 rounded-full bg-cream px-6 text-ink hover:bg-cream/90")}>
          Build your plan
        </Link>
      </section>
    </main>
  );
}

export const Route = createFileRoute("/_public/menu")({
  loader: async () => {
    const [urls, week] = await Promise.all([getSiteUrls(), loadWeekMenu()]);
    return { ...urls, ...week };
  },
  head: ({ loaderData }) =>
    loaderData ? pageHead({ title: "This week’s menu - Gharka", description: DESCRIPTION, path: "/menu", publicUrl: loaderData.publicUrl }) : {},
  component: Menu,
});
