import { Button } from "@foundry/ui/admin/button";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { Input } from "@foundry/ui/admin/input";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { PencilIcon } from "lucide-react";
import { useState } from "react";
import { Choice, Field } from "../../../../../components/customers/forms";
import { FormDialog } from "../../../../../components/page/form-dialog";
import { StatusBadge } from "../../../../../components/page/row-actions";
import { errorText } from "../../../../../lib/error-copy";
import { mealTimesFn, updateMealTimeFn } from "../../../../../lib/meal-times/meal-times.fns";
import type { MealTimeRow } from "../../../../../lib/meal-times/service";

export const Route = createFileRoute("/app/staff/kitchen/catalog/meal-times")({
  loader: () => mealTimesFn(),
  pendingComponent: () => <ListSkeleton />,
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

function MealTimesPage() {
  const data = Route.useLoaderData();
  const [editing, setEditing] = useState<MealTimeRow | null>(null);
  if (!data) return <DeniedState />;

  return (
    <div className="grid gap-2 pb-8">
      <Panel>
        <ResourceTable
          label="Meal times"
          rows={data.mealTimes}
          rowKey={(t) => t.id}
          empty="No meal times yet."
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
      {editing ? <MealTimeDialog key={editing.id} time={editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function MealTimeDialog({ time, onClose }: { time: MealTimeRow; onClose: () => void }) {
  const [label, setLabel] = useState(time.label);
  const [icon, setIcon] = useState(time.icon || "plate");
  const [sortOrder, setSortOrder] = useState(String(time.sortOrder));
  const [multiplier, setMultiplier] = useState(String(time.multiplier / 100));
  const [main, setMain] = useState(time.main);
  const [active, setActive] = useState(time.active);
  const save = async () => {
    const res = await updateMealTimeFn({
      data: { id: time.id, label, icon: icon === "plate" ? null : icon, sortOrder: Number(sortOrder), active, main, multiplier: Number(multiplier) },
    });
    return !res.ok && res.code === "invalid" ? { ...res, message: "At least one active meal time must stay a main meal." } : res;
  };
  return (
    <FormDialog title={`Edit ${time.label}`} description="A multiplier of 1.2 charges 120% of this meal's share of the food price." run={save} success="Meal time saved" onClose={onClose}>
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
