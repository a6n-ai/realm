import { Button } from "@foundry/ui/admin/button";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { Input } from "@foundry/ui/admin/input";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { FilterMenu } from "@foundry/ui/admin/filter-menu";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { useConsoleRouter } from "@foundry/ui/admin/router";
import { SearchInput, Toolbar } from "@foundry/ui/admin/toolbar";
import { useUrlFilter } from "@foundry/ui/admin/use-url-filter";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { ListFilterIcon, PencilIcon, PlusIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Choice, Field } from "../../../../../components/customers/forms";
import { FormDialog } from "../../../../../components/page/form-dialog";
import { StatusBadge } from "../../../../../components/page/row-actions";
import { errorText } from "../../../../../lib/error-copy";
import { createMealTimeFn, mealTimesFn, updateMealTimeFn } from "../../../../../lib/meal-times/meal-times.fns";
import type { MealTimeRow } from "../../../../../lib/meal-times/service";

type Search = { q?: string; kind?: string; status?: string };
const text = (v: unknown) => (typeof v === "string" && v ? v : undefined);

export const Route = createFileRoute("/app/staff/kitchen/catalog/meal-times")({
  validateSearch: (s: Record<string, unknown>): Search => ({ q: text(s.q), kind: text(s.kind), status: text(s.status) }),
  loader: () => mealTimesFn(),
  pendingComponent: MealTimesLoading,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: MealTimesPage,
});

// The icons the customer's meal picker draws; "plate" is its fallback and is stored as no icon.
const ICONS = [
  { value: "plate", label: "Plate" },
  { value: "sunrise", label: "Sunrise" },
  { value: "cookie", label: "Cookie" },
  { value: "sun", label: "Sun" },
  { value: "moon", label: "Moon" },
];

function MealTimesHead({ q, setQ, filters, children }: { q: string; setQ: (v: string) => void; filters: ReactNode; children?: ReactNode }) {
  return (
    <Toolbar search={<SearchInput value={q} onChange={setQ} placeholder="Search meal times" />} filters={filters}>
      {children}
    </Toolbar>
  );
}

function MealTimesLoading() {
  const [q, setQ] = useUrlFilter("q");
  return (
    <div className="grid gap-2">
      <MealTimesHead q={q} setQ={setQ} filters={<Button variant="outline" prefix={<ListFilterIcon />} disabled>Filter</Button>} />
      <ListSkeleton />
    </div>
  );
}

function MealTimesPage() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = useConsoleRouter().useNavigate();
  const [q, setQ] = useUrlFilter("q");
  const [editing, setEditing] = useState<MealTimeRow | null>(null);
  const [creating, setCreating] = useState(false);
  if (!data) return <DeniedState />;
  const needle = q.trim().toLowerCase();
  const rows = data.mealTimes.filter(
    (t) => (!needle || t.label.toLowerCase().includes(needle)) && (!search.kind || t.main === (search.kind === "main")) && (!search.status || t.active === (search.status === "active")),
  );

  return (
    <div className="grid gap-2 pb-8">
      <MealTimesHead
        q={q}
        setQ={setQ}
        filters={
          <FilterMenu
            value={search}
            onChange={(next) => navigate({ search: next, replace: true })}
            facets={[
              { key: "kind", label: "Kind", options: [{ value: "main", label: "Main meal" }, { value: "other", label: "Not a main meal" }] },
              { key: "status", label: "Status", options: [{ value: "active", label: "Active" }, { value: "retired", label: "Retired" }] },
            ]}
          />
        }
      >
        {data.canEdit ? (
          <Button prefix={<PlusIcon />} onClick={() => setCreating(true)}>
            New meal time
          </Button>
        ) : null}
      </MealTimesHead>
      <Panel>
        <ResourceTable
          label="Meal times"
          rows={rows}
          rowKey={(t) => t.id}
          empty={data.mealTimes.length ? "No meal time matches that search." : "No meal times yet."}
          columns={[
            { header: "Meal time", kind: "name", cell: (t) => t.label },
            { header: "Main meal", cell: (t) => (t.main ? "Yes" : "No") },
            { header: "Price multiplier", numeric: true, cell: (t) => `× ${t.multiplier / 100}` },
            { header: "Order", numeric: true, secondary: true, cell: (t) => t.sortOrder },
            { header: "Status", cell: (t) => <StatusBadge active={t.active} /> },
            ...(data.canEdit
              ? [{ header: "Actions", cell: (t: MealTimeRow) => (
                  <span className="flex justify-end">
                    <Button variant="ghost" size="icon" aria-label={`Edit ${t.label}`} title="Edit meal time" onClick={() => setEditing(t)}>
                      <PencilIcon />
                    </Button>
                  </span>
                ) }]
              : []),
          ]}
        />
      </Panel>
      {creating ? <MealTimeDialog time={null} nextOrder={Math.max(-1, ...data.mealTimes.map((t) => t.sortOrder)) + 1} onClose={() => setCreating(false)} /> : null}
      {editing ? <MealTimeDialog key={editing.id} time={editing} nextOrder={editing.sortOrder} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

/** `time` null makes a new one, placed at `nextOrder`. */
function MealTimeDialog({ time, nextOrder, onClose }: { time: MealTimeRow | null; nextOrder: number; onClose: () => void }) {
  const [label, setLabel] = useState(time?.label ?? "");
  const [icon, setIcon] = useState(time?.icon || "plate");
  const [sortOrder, setSortOrder] = useState(String(nextOrder));
  const [multiplier, setMultiplier] = useState(String((time?.multiplier ?? 100) / 100));
  const [main, setMain] = useState(time?.main ?? false);
  const [active, setActive] = useState(time?.active ?? true);
  const save = async () => {
    const data = { label, icon: icon === "plate" ? null : icon, sortOrder: Number(sortOrder), active, main, multiplier: Number(multiplier) };
    const res = time ? await updateMealTimeFn({ data: { id: time.id, ...data } }) : await createMealTimeFn({ data });
    if (res.ok || res.code !== "invalid") return res;
    return { ...res, message: time ? "At least one active meal time must stay a main meal." : "Eight meal times is the most there can be." };
  };
  return (
    <FormDialog
      title={time ? `Edit ${time.label}` : "New meal time"}
      description={`A multiplier of 1.2 charges 120% of this meal's share of the food price.${time ? "" : " Customers see a new meal time once a meal size has an item for it."}`}
      run={save}
      success={time ? "Meal time saved" : "Meal time added"}
      onClose={onClose}
    >
      <Field id="mt-label" label="Name">
        <Input id="mt-label" required maxLength={64} value={label} onChange={(e) => setLabel(e.target.value)} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="mt-icon" label="Icon">
          <Choice id="mt-icon" value={icon} options={ICONS} onChange={setIcon} placeholder="Icon" />
        </Field>
        <Field id="mt-multiplier" label="Price multiplier">
          <Input id="mt-multiplier" type="number" inputMode="decimal" step="0.01" min={0.1} max={5} required value={multiplier} onChange={(e) => setMultiplier(e.target.value)} />
        </Field>
        <Field id="mt-order" label="Order">
          <Input id="mt-order" type="number" inputMode="numeric" step={1} min={0} max={1000} required value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={main} onCheckedChange={(v) => setMain(v === true)} />
        Main meal (every order needs at least one)
      </label>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={active} onCheckedChange={(v) => setActive(v === true)} />
        Active
      </label>
    </FormDialog>
  );
}
