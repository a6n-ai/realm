import { Button } from "@foundry/ui/admin/button";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { Input } from "@foundry/ui/admin/input";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { Pager } from "@foundry/ui/admin/pager";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { PencilIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { Choice, Field } from "../../../../../components/customers/forms";
import { FormDialog } from "../../../../../components/page/form-dialog";
import { HowItWorks } from "../../../../../components/page/how-it-works";
import { ListToolbar } from "../../../../../components/page/list-toolbar";
import { filterRows, listSearch, usePaged } from "../../../../../components/page/paging";
import { ActionButton, StatusBadge } from "../../../../../components/page/row-actions";
import { errorText } from "../../../../../lib/error-copy";
import { createMealTimeFn, mealTimesFn, updateMealTimeFn } from "../../../../../lib/meal-times/meal-times.fns";
import type { PickRule } from "../../../../../lib/orders/meal-pick";
import type { MealTimeRow } from "../../../../../lib/meal-times/service";

export const Route = createFileRoute("/app/staff/kitchen/catalog/meal-times")({
  validateSearch: (s: Record<string, unknown>) => listSearch(s, "kind", "status"),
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

function MealTimesLoading() {
  return (
    <div className="grid gap-2">
      <ListToolbar placeholder="Search meal times" />
      <ListSkeleton />
    </div>
  );
}

function MealTimesPage() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const [editing, setEditing] = useState<MealTimeRow | null>(null);
  const [creating, setCreating] = useState(false);
  const paged = usePaged(
    filterRows(data?.mealTimes ?? [], search, (t) => [t.label], {
      kind: (t, v) => t.main === (v === "main"),
      status: (t, v) => t.active === (v === "active"),
    }),
  );
  if (!data) return <DeniedState />;

  return (
    <div className="grid gap-2 pb-8">
      <HowItWorks>
        <ul>
          <li>A meal time is one of the meals in a day. Meal sizes list what goes in each one.</li>
          <li>{`A customer picks at least ${data.rule.minMeals} ${data.rule.minMeals === 1 ? "meal" : "meals"}, and at least ${data.rule.minMain} must be a main meal.`} Change this in Settings &gt; Kitchen.</li>
          <li>The price multiplier changes the price of a meal: 1.2 charges 120% of that meal's share of the food price.</li>
          <li>Order sets where the meal sits in the list. A new meal time shows to customers once a meal size has an item for it.</li>
        </ul>
      </HowItWorks>
      <p className="text-sm text-muted-foreground">
        Minimums are set in <ConsoleLink to="/app/staff/settings/kitchen" className="text-(--link) underline-offset-4 hover:underline">Settings &gt; Kitchen</ConsoleLink>
      </p>
      <ListToolbar
        placeholder="Search meal times"
        facets={[
          { key: "kind", label: "Kind", options: [{ value: "main", label: "Main meal" }, { value: "other", label: "Not a main meal" }] },
          { key: "status", label: "Status", options: [{ value: "active", label: "Active" }, { value: "retired", label: "Retired" }] },
        ]}
      >
        {data.canEdit ? (
          <Button prefix={<PlusIcon />} onClick={() => setCreating(true)}>
            New meal time
          </Button>
        ) : null}
      </ListToolbar>
      <Panel>
        <ResourceTable
          label="Meal times"
          rows={paged.rows}
          offset={paged.offset}
          rowKey={(t) => t.id}
          empty={data.mealTimes.length ? "No meal time matches that search." : "No meal times yet."}
          columns={[
            { header: "Meal time", kind: "name", cell: (t) => t.label },
            { header: "Main meal", cell: (t) => (t.main ? "Yes" : "No") },
            { header: "Price multiplier", numeric: true, cell: (t) => `× ${t.multiplier / 100}` },
            { header: "Order", numeric: true, secondary: true, cell: (t) => t.sortOrder },
            { header: "Status", cell: (t) => <StatusBadge active={t.active} /> },
            ...(data.canEdit
              ? [{ header: "Actions", numeric: true, cell: (t: MealTimeRow) => (
                  <span className="flex justify-end">
                    <ActionButton tip="Edit meal time" aria-label={`Edit ${t.label}`} onClick={() => setEditing(t)}>
                      <PencilIcon />
                    </ActionButton>
                  </span>
                ) }]
              : []),
          ]}
        />
      </Panel>
      <Pager page={paged.page} pages={paged.pages} />
      {creating ? <MealTimeDialog time={null} rule={data.rule} nextOrder={Math.max(-1, ...data.mealTimes.map((t) => t.sortOrder)) + 1} onClose={() => setCreating(false)} /> : null}
      {editing ? <MealTimeDialog key={editing.id} time={editing} rule={data.rule} nextOrder={editing.sortOrder} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

/** `time` null makes a new one, placed at `nextOrder`. */
function MealTimeDialog({ time, rule, nextOrder, onClose }: { time: MealTimeRow | null; rule: PickRule; nextOrder: number; onClose: () => void }) {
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
    return { ...res, message: time ? `That would leave too few meal times. Settings > Kitchen asks customers to pick at least ${rule.minMeals} ${rule.minMeals === 1 ? "meal" : "meals"}, ${rule.minMain} of them main. Lower the minimums there first.` : "Eight meal times is the most there can be." };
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
        Main meal (counts towards the fewest main meals in Settings &gt; Kitchen)
      </label>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={active} onCheckedChange={(v) => setActive(v === true)} />
        Active
      </label>
    </FormDialog>
  );
}
