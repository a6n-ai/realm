import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { Explore } from "../../components/catalog/explore";
import { Crumbs, DishSections, Missing, PlanSizes, TEXT_LINK } from "../../components/catalog/parts";
import { PlanBadge } from "../../components/catalog/plan-badge";
import { PlanPicture } from "../../components/catalog/pictures";
import { CARD, PAGE } from "../../components/home/parts";
import { planPageFn } from "../../lib/catalog/public.fns";
import { breadcrumbs, pageHead, structuredData } from "../../lib/site";
import { getSiteUrls } from "../../lib/site.fns";

export const Route = createFileRoute("/_public/plans/$plan")({
  loader: async ({ params }) => {
    const [urls, page] = await Promise.all([getSiteUrls(), planPageFn({ data: { slug: params.plan } })]);
    if (!page) throw notFound();
    return { ...urls, ...page };
  },
  staleTime: 10_000,
  head: ({ loaderData }) => {
    if (!loaderData) return {};
    const { plan, publicUrl, total } = loaderData;
    const price = plan.fromAed === null ? "" : ` Fewer meals from AED ${plan.fromAed} a day.`;
    const sizes = new Intl.ListFormat("en-GB").format(new Set(plan.sizes.map((s) => s.sizeName)));
    const head = pageHead({
      title: `${plan.name} meal plan in Dubai - Gharka`,
      description: `${plan.name} Indian meal plan delivered daily in Dubai: ${total} dishes${sizes && `, ${sizes}`}.${price}`,
      path: `/plans/${plan.key}`,
      publicUrl,
    });
    const prices = plan.sizes.flatMap((s) => [s.fromAed, s.priceAed]);
    return {
      ...head,
      scripts: [
        ...(prices.length
          ? [
              structuredData({
                "@type": "Product",
                name: `${plan.name} meal plan`,
                description: plan.description ?? undefined,
                brand: { "@type": "Brand", name: "Gharka" },
                offers: { "@type": "AggregateOffer", priceCurrency: "AED", lowPrice: Math.min(...prices), highPrice: Math.max(...prices), offerCount: plan.sizes.length },
              }),
            ]
          : []),
        breadcrumbs(publicUrl, [["Home", "/"], ["Meal plans", "/plans"], [plan.name, `/plans/${plan.key}`]]),
      ],
    };
  },
  component: Plan,
  notFoundComponent: () => <Missing what="plan" to="/plans" />,
});

function Plan() {
  const { plan, others, sections } = Route.useLoaderData();
  const meals = [...new Set(plan.sizes.flatMap((s) => s.meals))];
  return (
    <main className={cn(PAGE, "pb-16")}>
      <Crumbs trail={[{ label: "Meal plans", to: "/plans" }]} current={plan.name} />
      <div className="grid gap-8 pt-4 lg:grid-cols-2 lg:items-start lg:gap-16 lg:pt-8">
        <header>
          <PlanPicture plan={plan} eager className="mb-8 w-44 lg:w-56" />
          <PlanBadge plan={plan} className="mb-3" />
          <h1 className="type-h2 font-bold text-balance sm:type-h1">{plan.name} meal plan</h1>
          {plan.description && <p className="mt-4 type-body">{plan.description}</p>}
          {meals.length > 0 && <p className="mt-4 type-body text-muted-foreground">Meals on this plan, depending on the size: {meals.join(", ").toLowerCase()}.</p>}
          <Link data-cta to="/plan" search={{ plan: plan.key }} className={cn(buttonVariants({ size: "lg" }), "mt-6 h-12 rounded-full px-6.5")}>
            Build your plan
          </Link>
        </header>
        <section className={cn(CARD, "p-5 sm:p-7")}>
          <h2 className="pb-4 type-title font-semibold">Sizes and prices</h2>
          <PlanSizes plan={plan} />
        </section>
      </div>

      <div className="pt-6">
        <DishSections sections={sections} plan={plan.key} title={(label) => `${plan.name} ${label.toLowerCase()}`} see />
      </div>

      {others.length > 0 && (
        <nav aria-label="Other plans" className="flex flex-wrap gap-x-6 pt-14">
          {others.map((p) => (
            <Link key={p.key} to="/plans/$plan" params={{ plan: p.key }} className={TEXT_LINK}>
              {p.name} meal plan
            </Link>
          ))}
        </nav>
      )}
      <Explore className="pt-14" />
    </main>
  );
}
