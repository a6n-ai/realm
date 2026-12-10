import { DeniedState, ErrorState } from "@foundry/console/error-state";
import { FilterMenu } from "@foundry/console/filter-menu";
import { ListSkeleton } from "@foundry/console/list-skeleton";
import { ResourceTable } from "@foundry/console/resource-table";
import { useConsoleRouter } from "@foundry/console/router";
import { SearchInput, Toolbar } from "@foundry/console/toolbar";
import { useUrlFilter } from "@foundry/console/use-url-filter";
import { Badge } from "@foundry/ui/badge";
import { Button } from "@foundry/ui/button";
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { PlusIcon, UtensilsIcon } from "lucide-react";
import { useState } from "react";
import { DishDialog } from "../../../../../components/kitchen/dish-dialog";
import { VegMark } from "../../../../../components/kitchen/format";
import { EmptyState } from "../../../../../components/page/empty-state";
import { Panel } from "../../../../../components/page/panel";
import { catalogDishesFn } from "../../../../../lib/catalog/catalog.fns";
import { errorText } from "../../../../../lib/error-copy";
import { plansFn } from "../../../../../lib/kitchen/kitchen.fns";
import { SLOTS } from "../../../../../lib/kitchen/service";

type Search = { q?: string; category?: string; plan?: string; veg?: string; day?: string };
const text = (v: unknown) => ((typeof v === "string" && v) || typeof v === "number" ? String(v).slice(0, 100) : undefined);

export const Route = createFileRoute("/app/staff/kitchen/catalog/dishes")({
  validateSearch: (s: Record<string, unknown>): Search => ({ q: text(s.q), category: text(s.category), plan: text(s.plan), veg: text(s.veg), day: text(s.day) }),
  loader: async () => {
    const [catalog, plans] = await Promise.all([catalogDishesFn(), plansFn()]);
    return catalog && plans && { ...catalog, plans };
  },
  pendingComponent: () => <ListSkeleton />,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: DishesPage,
});

const DAY_OPTIONS = [{ value: "0", label: "Added in app" }, ...Array.from({ length: 14 }, (_, i) => ({ value: String(i + 1), label: `Day ${i + 1}` }))];

function DishesPage() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = useConsoleRouter().useNavigate();
  const goTo = useNavigate();
  const [q, setQ] = useUrlFilter("q");
  const [creating, setCreating] = useState(false);
  if (!data) return <DeniedState />;
  const needle = q.trim().toLowerCase();
  const rows = data.dishes.filter(
    (d) =>
      (!search.category || d.category === search.category) &&
      (!search.plan || d.planKeys.includes(search.plan)) &&
      (!search.veg || d.veg === (search.veg === "veg")) &&
      (!search.day || String(d.cycleDay) === search.day) &&
      (!needle || `${d.name} ${d.code}`.toLowerCase().includes(needle)),
  );
  const add = data.canEdit ? (
    <Button onClick={() => setCreating(true)}>
      <PlusIcon /> New dish
    </Button>
  ) : null;

  return (
    <div className="grid gap-2 pb-8">
      <Toolbar
        search={<SearchInput value={q} onChange={setQ} placeholder="Search dishes" />}
        filters={
          <FilterMenu
            value={search}
            onChange={(next) => navigate({ search: next, replace: true })}
            facets={[
              { key: "category", label: "Category", options: SLOTS.map((s) => ({ value: s.key, label: s.label })) },
              { key: "plan", label: "Plan", options: data.plans.map((p) => ({ value: p.key, label: p.name })) },
              { key: "veg", label: "Diet", options: [{ value: "veg", label: "Vegetarian" }, { value: "nonveg", label: "Non-vegetarian" }] },
              { key: "day", label: "Cycle day", options: DAY_OPTIONS },
            ]}
          />
        }
      >
        {add}
      </Toolbar>
      <Panel>
        <ResourceTable
          label="Dishes"
          rows={rows}
          rowKey={(d) => d.id}
          rowLabel={(d) => d.name}
          rowHref={(d) => ({ to: "/app/staff/kitchen/dishes/$code", params: { code: d.code }, search: { day: d.cycleDay || 1, tier: "M", from: "dishes" } })}
          empty={data.dishes.length ? "No dish matches that search." : <EmptyState icon={UtensilsIcon} title="No dishes yet" description="Add one, or import the workbook." action={add} />}
          columns={[
            { header: "Dish", kind: "name", cell: (d) => (
              <span className="flex items-center gap-2">
                <VegMark veg={d.veg} />
                {d.name}
                {d.active ? null : <Badge variant="secondary">Off</Badge>}
              </span>
            ) },
            { header: "Code", kind: "mono", secondary: true, cell: (d) => d.code },
            { header: "Category", cell: (d) => SLOTS.find((s) => s.key === d.category)?.label ?? "—" },
            { header: "Plans", secondary: true, cell: (d) => d.planKeys.map((k) => data.plans.find((p) => p.key === k)?.name ?? k).join(", ") || "—" },
            { header: "Cycle day", numeric: true, secondary: true, cell: (d) => d.cycleDay || "—" },
          ]}
        />
      </Panel>
      {creating ? <DishDialog onClose={() => setCreating(false)} onCreated={(code) => void goTo({ to: "/app/staff/kitchen/dishes/$code", params: { code }, search: { day: 1, tier: "M", from: "dishes" } })} /> : null}
    </div>
  );
}
