import { Button } from "@foundry/ui/admin/button";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { FormError } from "@foundry/ui/admin/form-error";
import { Input } from "@foundry/ui/admin/input";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { SettingsCard } from "@foundry/ui/admin/settings-card";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { Field } from "../../../../components/customers/forms";
import { useSubmit } from "../../../../components/page/form-dialog";
import { errorText } from "../../../../lib/error-copy";
import { kitchenSettingsFn, saveCostsFn, saveMenuCycleFn } from "../../../../lib/meal-times/meal-times.fns";
import type { KitchenSettings } from "../../../../lib/meal-times/service";

export const Route = createFileRoute("/app/staff/settings/kitchen")({
  loader: () => kitchenSettingsFn(),
  pendingComponent: () => <ListSkeleton />,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: KitchenSettingsPage,
});

function KitchenSettingsPage() {
  const data = Route.useLoaderData();
  if (!data) return <DeniedState />;
  return (
    <>
      <CostsCard settings={data.settings} canEdit={data.canEdit} />
      <CycleCard settings={data.settings} canEdit={data.canEdit} />
    </>
  );
}

const COSTS = [
  ["packagingPerDay", "Packaging, AED"],
  ["deliveryPerDay", "Delivery, AED"],
  ["labourPerDay", "Labour, AED"],
] as const;

function CostsCard({ settings, canEdit }: { settings: KitchenSettings; canEdit: boolean }) {
  const [costs, setCosts] = useState(() => ({
    packagingPerDay: String(settings.packagingPerDay),
    deliveryPerDay: String(settings.deliveryPerDay),
    labourPerDay: String(settings.labourPerDay),
  }));
  const { submit, error, pending } = useSubmit(
    () => saveCostsFn({ data: { packagingPerDay: Number(costs.packagingPerDay), deliveryPerDay: Number(costs.deliveryPerDay), labourPerDay: Number(costs.labourPerDay) } }),
    "Daily costs saved",
    () => {},
  );
  return (
    <form onSubmit={submit}>
      <SettingsCard
        title="Daily fixed costs"
        description="Charged in full each delivery day, however many meals are picked. Only the food part of a price follows the pick."
        footer={<FormError error={error} />}
        action={canEdit ? <Button type="submit" disabled={pending}>Save</Button> : undefined}
      >
        <div className="grid gap-4 sm:grid-cols-3">
          {COSTS.map(([key, label]) => (
            <Field key={key} id={key} label={label}>
              <Input id={key} type="number" inputMode="decimal" step="0.01" min={0} max={1000} required disabled={!canEdit} value={costs[key]} onChange={(e) => setCosts({ ...costs, [key]: e.target.value })} />
            </Field>
          ))}
        </div>
      </SettingsCard>
    </form>
  );
}

function CycleCard({ settings, canEdit }: { settings: KitchenSettings; canEdit: boolean }) {
  const [cycleStart, setStart] = useState(settings.cycleStart);
  const [days, setDays] = useState(String(settings.menuCycleDays));
  const max = settings.maxCycleDays;
  const { submit, error, pending } = useSubmit(
    async () => {
      const res = await saveMenuCycleFn({ data: { cycleStart, menuCycleDays: Number(days) } });
      return !res.ok && res.code === "invalid" ? { ...res, message: `The cycle cannot be longer than ${max} days, the last day that has a dish.` } : res;
    },
    "Menu cycle saved",
    () => {},
  );
  return (
    <form onSubmit={submit}>
      <SettingsCard
        title="Menu cycle"
        description={max ? `The menu repeats after this many days. Active dishes go up to day ${max}.` : "Add dishes to the catalog before setting the cycle length."}
        footer={<FormError error={error} />}
        action={canEdit ? <Button type="submit" disabled={pending}>Save</Button> : undefined}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="cycle-start" label="Day 1 of the cycle">
            <Input id="cycle-start" type="date" required disabled={!canEdit} value={cycleStart} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field id="cycle-days" label="Cycle length, days">
            <Input id="cycle-days" type="number" inputMode="numeric" step={1} min={1} max={max || undefined} required disabled={!canEdit} value={days} onChange={(e) => setDays(e.target.value)} />
          </Field>
        </div>
      </SettingsCard>
    </form>
  );
}
