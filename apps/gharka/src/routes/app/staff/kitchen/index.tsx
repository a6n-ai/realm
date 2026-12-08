import { DeniedState, ErrorState } from "@foundry/console/error-state";
import { ListSkeleton } from "@foundry/console/list-skeleton";
import { ResourceTable } from "@foundry/console/resource-table";
import { ConsoleLink } from "@foundry/console/router";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { ChefHatIcon } from "lucide-react";
import { aed, VegMark } from "../../../../components/kitchen/format";
import { TAB_LINK } from "../../../../components/link-class";
import { EmptyState } from "../../../../components/page/empty-state";
import { Panel } from "../../../../components/page/panel";
import { errorText } from "../../../../lib/error-copy";
import { kitchenDayFn } from "../../../../lib/kitchen/kitchen.fns";
import { kitchenSearch } from "../../../../lib/kitchen/schemas";
import type { DishRow, PlanRow } from "../../../../lib/kitchen/service";

export const Route = createFileRoute("/app/staff/kitchen/")({
  validateSearch: kitchenSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => kitchenDayFn({ data: deps }),
  pendingComponent: () => <ListSkeleton />,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: MenuCycle,
});

const DAYS = Array.from({ length: 14 }, (_, i) => i + 1);

function MenuCycle() {
  const data = Route.useLoaderData();
  const { day, tier } = Route.useSearch();
  if (!data) return <DeniedState />;
  const empty = data.slots.every((s) => s.dishes.length === 0);

  return (
    <div className="grid gap-6 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4">
        <nav aria-label="Cycle day" className="flex gap-1 overflow-x-auto">
          {DAYS.map((d) => (
            <ConsoleLink key={d} to="/app/staff/kitchen" search={{ day: d, tier }} data-active={d === day} aria-current={d === day ? "page" : undefined} className={TAB_LINK}>
              Day {d}
            </ConsoleLink>
          ))}
        </nav>
        <nav aria-label="Portion" className="flex gap-1">
          {(["S", "M", "L"] as const).map((t) => (
            <ConsoleLink key={t} to="/app/staff/kitchen" search={{ day, tier: t }} data-active={t === tier} aria-current={t === tier ? "page" : undefined} className={TAB_LINK}>
              {t}
            </ConsoleLink>
          ))}
        </nav>
      </div>
      {empty ? (
        <Panel>
          <EmptyState icon={ChefHatIcon} title="No dishes yet" description="Import the Master Meal System workbook: node scripts/import-kitchen.ts --file <workbook.xlsx>" />
        </Panel>
      ) : (
        data.slots.map((slot) => (
          <section key={slot.code} aria-labelledby={`slot-${slot.code}`} className="grid gap-2">
            <h2 id={`slot-${slot.code}`} className="px-4 text-sm font-medium">
              {slot.label} <span className="font-normal text-muted-foreground">· {slot.dishes.length} dishes</span>
            </h2>
            <Panel>
              <ResourceTable
                label={slot.label}
                rows={slot.dishes}
                rowKey={(d) => d.id}
                rowLabel={(d) => d.name}
                rowHref={(d) => ({ to: "/app/staff/kitchen/dishes/$code", params: { code: d.code }, search: { day, tier } })}
                empty="No dishes in this slot."
                columns={[
                  { header: "Dish", kind: "name", cell: (d) => <DishName dish={d} /> },
                  { header: "Region", secondary: true, cell: (d) => d.region ?? "—" },
                  ...data.plans.map((p) => ({ header: p.name, numeric: true, cell: (d: DishRow) => <PlanCell dish={d} plan={p} /> })),
                ]}
              />
            </Panel>
          </section>
        ))
      )}
    </div>
  );
}

function DishName({ dish }: { dish: DishRow }) {
  return (
    <span className="flex items-center gap-2">
      <VegMark veg={dish.veg} />
      <span>{dish.name}</span>
      <span className="font-mono text-xs text-muted-foreground">{dish.option}</span>
    </span>
  );
}

// A dish is offered to a plan only when it has recipe lines for it (the Vegetarian plan never gets non-veg).
function PlanCell({ dish, plan }: { dish: DishRow; plan: PlanRow }) {
  const t = dish.byPlan[plan.key];
  if (!t) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="grid">
      <span>{Math.round(t.kcal)} kcal</span>
      <span className="text-xs text-muted-foreground">
        {Math.round(t.protein)} g P · {aed(t.costAed)}
      </span>
    </span>
  );
}
