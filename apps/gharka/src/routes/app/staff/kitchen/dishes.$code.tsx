import { DeniedState, ErrorState } from "@foundry/console/error-state";
import { ListSkeleton } from "@foundry/console/list-skeleton";
import { ResourceTable } from "@foundry/console/resource-table";
import { ConsoleLink } from "@foundry/console/router";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { ChefHatIcon } from "lucide-react";
import { aed, VegMark } from "../../../../components/kitchen/format";
import { LINK } from "../../../../components/link-class";
import { EmptyState } from "../../../../components/page/empty-state";
import { Panel } from "../../../../components/page/panel";
import { errorText } from "../../../../lib/error-copy";
import { kitchenDishFn } from "../../../../lib/kitchen/kitchen.fns";
import { kitchenSearch } from "../../../../lib/kitchen/schemas";
import { SLOTS } from "../../../../lib/kitchen/service";

export const Route = createFileRoute("/app/staff/kitchen/dishes/$code")({
  validateSearch: kitchenSearch,
  loaderDeps: ({ search }) => ({ tier: search.tier }),
  loader: ({ params, deps }) => kitchenDishFn({ data: { code: params.code, tier: deps.tier } }),
  pendingComponent: () => <ListSkeleton />,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: DishPage,
});

const ROLE: Record<string, string> = { C: "Carb", F: "Flavour", P: "Protein", V: "Veg", B: "Base" };

function DishPage() {
  const data = Route.useLoaderData();
  const { day, tier } = Route.useSearch();
  if (!data) return <DeniedState />;
  const back = (
    <ConsoleLink to="/app/staff/kitchen" search={{ day, tier }} className={LINK}>
      Back to day {day}
    </ConsoleLink>
  );
  if (!data.dish)
    return (
      <Panel>
        <EmptyState icon={ChefHatIcon} title="Dish not found" description="It may have been removed by the last import." action={back} />
      </Panel>
    );
  const dish = data.dish;
  const offered = data.plans.filter((p) => dish.byPlan[p.key]);

  return (
    <div className="grid gap-6 px-4 pb-8">
      <div className="grid gap-2">
        <p className="text-sm">{back}</p>
        <h2 className="flex items-center gap-2 text-xl font-semibold">
          <VegMark veg={dish.veg} /> {dish.name}
        </h2>
        <p className="text-sm text-muted-foreground">
          <span className="font-mono text-xs">{dish.code}</span> · Day {dish.cycleDay} · {SLOTS.find((s) => s.code === dish.slot)?.label} · {dish.region ?? "—"} · {tier} portion
        </p>
        {dish.description ? <p className="max-w-2xl text-sm">{dish.description}</p> : null}
      </div>

      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {offered.map((p) => {
          const t = dish.byPlan[p.key];
          return (
            <div key={p.key} className="grid gap-1 rounded-xl border bg-card p-4">
              <dt className="text-sm font-medium">{p.name}</dt>
              <dd className="grid gap-0.5 text-sm tabular-nums">
                <span className="text-lg font-semibold">{Math.round(t.kcal)} kcal</span>
                <span className="text-muted-foreground">
                  P {t.protein.toFixed(1)} g · C {t.carbs.toFixed(1)} g · F {t.fat.toFixed(1)} g · Fibre {t.fibre.toFixed(1)} g
                </span>
                <span>Food cost {aed(t.costAed)}</span>
              </dd>
            </div>
          );
        })}
      </dl>

      {offered.map((p) => (
        <section key={p.key} className="grid gap-2">
          <h3 className="text-sm font-medium">{p.name} recipe</h3>
          <div className="-mx-4">
            <Panel>
              <ResourceTable
                label={`${p.name} recipe`}
                rows={dish.lines.filter((l) => l.planKey === p.key)}
                rowKey={(l) => `${l.ingredient}-${l.role}`}
                empty="No recipe lines."
                columns={[
                  { header: "Ingredient", kind: "name", cell: (l) => l.ingredient },
                  { header: "Role", cell: (l) => ROLE[l.role] ?? l.role },
                  { header: "S", numeric: true, cell: (l) => `${l.gramsS} g` },
                  { header: "M", numeric: true, cell: (l) => `${l.gramsM} g` },
                  { header: "L", numeric: true, cell: (l) => `${l.gramsL} g` },
                ]}
              />
            </Panel>
          </div>
        </section>
      ))}
    </div>
  );
}
