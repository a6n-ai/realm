import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useState } from "react";
import { Explore } from "../../components/catalog/explore";
import { Crumbs, DishList, Missing } from "../../components/catalog/parts";
import { DishPicture } from "../../components/catalog/pictures";
import { PHOTOS } from "../../components/home/content";
import { CARD, DietMark, PAGE, Pill } from "../../components/home/parts";
import type { PublicDishDetail } from "../../lib/catalog/public";
import { dishPageFn } from "../../lib/catalog/public.fns";
import { breadcrumbs, pageHead, structuredData } from "../../lib/site";
import { getSiteUrls } from "../../lib/site.fns";

/** The line under the dish's name in search results: about 155 characters. */
function dishSummary({ name, description, ingredients }: PublicDishDetail) {
  const text = `${description ?? name} Made with ${ingredients.slice(0, 6).join(", ")}.`;
  return text.length > 155 ? `${text.slice(0, 154).replace(/\s+\S*$/, "")}…` : text;
}

export const Route = createFileRoute("/_public/dishes/$slug")({
  loader: async ({ params }) => {
    const [urls, dish] = await Promise.all([getSiteUrls(), dishPageFn({ data: { slug: params.slug } })]);
    if (!dish) throw notFound();
    return { ...urls, dish };
  },
  staleTime: 60_000,
  head: ({ loaderData }) => {
    if (!loaderData) return {};
    const { dish, publicUrl } = loaderData;
    const description = dishSummary(dish);
    const head = pageHead({ title: `${dish.name}: ingredients and nutrition - Gharka`, description, path: `/dishes/${dish.slug}`, publicUrl });
    const n = dish.recipes[0];
    return {
      ...head,
      scripts: [
        structuredData({
          "@type": "MenuItem",
          name: dish.name,
          description: dish.description ?? description,
          ...(dish.veg ? { suitableForDiet: "https://schema.org/VegetarianDiet" } : {}),
          ...(n
            ? { nutrition: { "@type": "NutritionInformation", calories: `${n.kcal} calories`, proteinContent: `${n.protein} g`, carbohydrateContent: `${n.carbs} g`, fatContent: `${n.fat} g`, fiberContent: `${n.fibre} g` } }
            : {}),
        }),
        breadcrumbs(publicUrl, [["Home", "/"], ["Dishes", "/dishes"], [dish.name, `/dishes/${dish.slug}`]]),
      ],
    };
  },
  component: Dish,
  notFoundComponent: () => <Missing what="dish" to="/dishes" />,
});

function Dish() {
  const { dish } = Route.useLoaderData();
  // Kept with the dish it was picked on, so moving to a related dish starts on its first plan.
  const [picked, setPicked] = useState<{ slug: string; plan: string }>();
  const plan = picked?.slug === dish.slug ? picked.plan : dish.recipes[0]?.planKey;

  return (
    <main className={cn(PAGE, "pb-16")}>
      <Crumbs trail={[{ label: "Dishes", to: "/dishes" }]} current={dish.name} />
      <header className="max-w-3xl pt-4 lg:pt-8">
        {(dish.image || PHOTOS.has(dish.name.toLowerCase())) && <DishPicture name={dish.name} image={dish.image} className="mb-8 w-44 lg:w-56" />}
        <h1 className="type-h2 font-bold text-balance sm:type-h1">{dish.name}</h1>
        <p className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 type-label text-muted-foreground">
          <span className="flex items-center gap-2">
            <DietMark veg={dish.veg} />
            {dish.veg ? "Vegetarian" : "Non-vegetarian"}
          </span>
          <span>{dish.categoryLabel}</span>
          {dish.region && <span>{dish.region}</span>}
        </p>
        {dish.description && <p className="mt-4 type-body">{dish.description}</p>}
      </header>

      {dish.recipes.length > 1 && (
        <div role="group" aria-label="Show the recipe for" className="mt-8 flex gap-2 overflow-x-auto pb-1">
          {dish.recipes.map((r) => (
            <Pill key={r.planKey} selected={plan === r.planKey} onClick={() => setPicked({ slug: dish.slug, plan: r.planKey })}>
              {r.planName}
            </Pill>
          ))}
        </div>
      )}

      {/* Every plan's recipe is in the page; the pills only choose which one is seen. */}
      {dish.recipes.map((r) => (
        <div key={r.planKey} hidden={plan !== r.planKey} className="mt-6 grid gap-10 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-start lg:gap-16">
          <section>
            <h2 className="type-h3 font-semibold">Ingredients in the {r.planName} recipe</h2>
            <ul className="mt-4">
              {r.ingredients.map((i) => (
                <li key={i} className="border-t border-border py-3 type-h3 font-light first-letter:uppercase">
                  {i}
                </li>
              ))}
            </ul>
            <p className="border-t border-border pt-3 type-caption text-muted-foreground">Listed from most to least. Masalas, pickles and gravies are not broken down further, so do not rely on this list for an allergy.</p>
          </section>
          <section className={cn(CARD, "p-6 lg:sticky lg:top-6")}>
            <h2 className="type-title font-semibold">Nutrition, one medium serving</h2>
            <dl className="mt-4 tabular-nums">
              {(
                [
                  ["Calories", `${r.kcal} kcal`],
                  ["Protein", `${r.protein} g`],
                  ["Carbohydrate", `${r.carbs} g`],
                  ["Fat", `${r.fat} g`],
                  ["Fibre", `${r.fibre} g`],
                ] as const
              ).map(([term, value]) => (
                <div key={term} className="flex justify-between gap-4 border-t border-border py-2.5">
                  <dt className="type-body-s text-muted-foreground">{term}</dt>
                  <dd className="type-label font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-2 type-caption text-muted-foreground">Estimated from the recipe.</p>
            <Link to="/plan" search={{ plan: r.planKey }} className={cn(buttonVariants({ size: "lg" }), "mt-5 h-12 w-full rounded-full")}>
              Build a {r.planName} plan
            </Link>
            <Link to="/plans/$plan" params={{ plan: r.planKey }} className="mt-2 flex min-h-11 items-center justify-center rounded-full type-label font-medium hover:text-brand focus-visible:outline-2 focus-visible:outline-ring">
              Sizes and prices
            </Link>
          </section>
        </div>
      ))}

      {dish.related.length > 0 && (
        <section className="pt-16">
          <h2 className="pb-3 type-h2 font-bold">More {dish.categoryLabel.toLowerCase()} dishes</h2>
          <DishList dishes={dish.related} />
        </section>
      )}
      <Explore className="pt-14" />
    </main>
  );
}
