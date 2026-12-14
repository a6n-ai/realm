import { Button } from "@foundry/ui/admin/button";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { Input } from "@foundry/ui/admin/input";
import { Label } from "@foundry/ui/admin/label";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { runAction } from "@foundry/ui/admin/run-action";
import { Toggle } from "@foundry/ui/admin/toggle";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { ArrowDownIcon, ArrowUpIcon, PencilIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { Choice, Field } from "../../../../components/customers/forms";
import { FormDialog } from "../../../../components/page/form-dialog";
import { ActionButton, StatusBadge } from "../../../../components/page/row-actions";
import { PeriodPicker } from "../../../../components/subscribe/period-picker";
import { movePeriodFn, orderPeriodsFn, savePeriodFn, setPeriodActiveFn } from "../../../../lib/delivery-options/delivery-options.fns";
import { savePeriodSchema } from "../../../../lib/delivery-options/schemas";
import { errorText } from "../../../../lib/error-copy";
import { DAY_SET_PRESETS, daySetLabel, defaultPick, lengthLabel, type OrderPeriod, type PeriodPick, type PeriodUnit, setKey } from "../../../../lib/order-periods/period";
import { sortedWeekdays, WEEKDAY_CODES, type WeekdayCode } from "../../../../lib/rules";
import { WEEKDAYS } from "../../../../lib/settings/schemas";

export const Route = createFileRoute("/app/staff/settings/order-periods")({
  loader: () => orderPeriodsFn(),
  pendingComponent: ListSkeleton,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: OrderPeriodsPage,
});

function OrderPeriodsPage() {
  const data = Route.useLoaderData();
  const router = useRouter();
  const [editing, setEditing] = useState<OrderPeriod | "new" | null>(null);
  const [pick, setPick] = useState<Partial<PeriodPick>>({});
  const [pending, setPending] = useState(false);
  if (!data) return <DeniedState />;

  const { periods } = data;
  const onSale = periods.filter((p) => p.active);
  const preview = defaultPick(onSale, pick);
  const act = async (run: () => Promise<unknown>, done: string) => {
    setPending(true);
    await runAction(run, done, () => router.invalidate(), errorText);
    setPending(false);
  };

  return (
    <>
      {data.canUpdate ? (
        <div className="flex justify-end">
          <Button prefix={<PlusIcon />} onClick={() => setEditing("new")}>
            New period
          </Button>
        </div>
      ) : null}
      <div className="grid min-w-0 items-start gap-6 2xl:grid-cols-[minmax(0,1fr)_24rem]">
        <Panel>
          <ResourceTable
            label="Order periods"
            rows={periods}
            rowKey={(p) => p.id}
            empty="No order periods yet. Plans are not on sale until you add one."
            columns={[
              { header: "Name", kind: "name", cell: (p) => p.label },
              { header: "Length", cell: (p) => lengthLabel(p) },
              { header: "Days", secondary: true, cell: (p) => p.daySets.map(daySetLabel).join(" or ") },
              { header: "Up to", numeric: true, secondary: true, cell: (p) => p.maxCount },
              {
                header: "On sale",
                cell: (p) =>
                  data.canUpdate ? (
                    <Toggle aria-label={`Sell ${p.label}`} checked={p.active} disabled={pending} onChange={(active) => void act(() => setPeriodActiveFn({ data: { id: p.id, active } }), active ? "Period on sale" : "Period off sale")} />
                  ) : (
                    <StatusBadge active={p.active} />
                  ),
              },
              ...(data.canUpdate
                ? [{ header: "Actions", numeric: true, cell: (p: OrderPeriod) => {
                    const at = periods.indexOf(p);
                    return (
                      <span className="flex justify-end gap-1">
                        <ActionButton tip="Move up" aria-label={`Move ${p.label} up`} disabled={pending || at === 0} onClick={() => void act(() => movePeriodFn({ data: { id: p.id, direction: "up" } }), "Order saved")}>
                          <ArrowUpIcon />
                        </ActionButton>
                        <ActionButton tip="Move down" aria-label={`Move ${p.label} down`} disabled={pending || at === periods.length - 1} onClick={() => void act(() => movePeriodFn({ data: { id: p.id, direction: "down" } }), "Order saved")}>
                          <ArrowDownIcon />
                        </ActionButton>
                        <ActionButton tip="Edit period" aria-label={`Edit ${p.label}`} disabled={pending} onClick={() => setEditing(p)}>
                          <PencilIcon />
                        </ActionButton>
                      </span>
                    );
                  } }]
                : []),
            ]}
          />
        </Panel>
        <section aria-label="Customer preview" className="grid gap-4 rounded-lg border bg-card p-4">
          <h2 className="text-sm font-medium text-muted-foreground">What customers see</h2>
          {preview ? <PeriodPicker periods={onSale} value={preview} onChange={setPick} /> : <p className="text-sm text-muted-foreground">Nothing is on sale.</p>}
        </section>
      </div>
      {editing ? <PeriodDialog period={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

const UNITS = [
  { value: "days", label: "Days" },
  { value: "weeks", label: "Weeks" },
] as const;

function PeriodDialog({ period, onClose }: { period: OrderPeriod | null; onClose: () => void }) {
  const [label, setLabel] = useState(period?.label ?? "");
  const [days, setDays] = useState(String(period?.days ?? 1));
  const [unit, setUnit] = useState<PeriodUnit>(period?.unit ?? "weeks");
  const [sets, setSets] = useState<string[]>(() => period?.daySets.map(setKey) ?? [setKey(DAY_SET_PRESETS[0].codes)]);
  const [maxCount, setMaxCount] = useState(String(period?.maxCount ?? 1));
  const [custom, setCustom] = useState<string[]>([]);

  const presets = DAY_SET_PRESETS.map((p) => setKey(p.codes));
  const offered = [...presets, ...sets.filter((s) => !presets.includes(s))];
  const toggle = (key: string, on: boolean) => setSets((all) => (on ? [...all, key] : all.filter((s) => s !== key)));
  const addCustom = () => {
    const key = setKey(custom);
    setSets((all) => (all.includes(key) ? all : [...all, key]));
    setCustom([]);
  };

  const save = async () => {
    if (!sets.length) return { ok: false as const, code: "invalid", message: "Pick at least one set of days." };
    // Shortest week first: the first set is the one a customer starts on.
    const daySets = sets.map((s) => sortedWeekdays(s.split(","))).sort((a, b) => a.length - b.length);
    const data = { id: period?.id, label, days: Number(days), unit, daySets, maxCount: Number(maxCount) };
    // The server's refusal carries no text, so say why here.
    const checked = savePeriodSchema.safeParse(data);
    if (!checked.success) return { ok: false as const, code: "invalid", message: checked.error.issues[0].message };
    const res = await savePeriodFn({ data });
    return !res.ok && res.code === "duplicate" ? { ...res, message: "Another period has this name." } : res;
  };

  return (
    <FormDialog title={period ? `Edit ${period.label}` : "New period"} description="Orders already made keep the days they were sold with." run={save} success="Period saved" onClose={onClose}>
      <Field id="op-name" label="Name">
        <Input id="op-name" required maxLength={40} placeholder="Monthly" value={label} onChange={(e) => setLabel(e.target.value)} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="op-length" label="Length">
          <Input id="op-length" type="number" inputMode="numeric" step={1} min={1} max={52} required value={days} onChange={(e) => setDays(e.target.value)} />
        </Field>
        <Field id="op-unit" label="Unit">
          <Choice id="op-unit" value={unit} options={UNITS} onChange={setUnit} placeholder="Unit" />
        </Field>
      </div>
      <fieldset className="grid gap-2">
        <legend className="text-sm font-medium">Delivery days a customer can pick</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {offered.map((key) => (
            <Label key={key} className="flex items-center gap-2 text-sm font-normal">
              <Checkbox className="mr-2" checked={sets.includes(key)} onCheckedChange={(v) => toggle(key, v === true)} />
              {daySetLabel(key.split(","))}
            </Label>
          ))}
        </div>
      </fieldset>
      <fieldset className="grid gap-2">
        <legend className="text-sm font-medium">Other days</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {sortedWeekdays(WEEKDAY_CODES).map((code: WeekdayCode) => (
            <Label key={code} className="flex items-center gap-2 text-sm font-normal">
              <Checkbox className="mr-2" checked={custom.includes(code)} onCheckedChange={(v) => setCustom((d) => (v === true ? [...d, code] : d.filter((x) => x !== code)))} />
              {WEEKDAYS[WEEKDAY_CODES.indexOf(code)]}
            </Label>
          ))}
        </div>
        <Button type="button" variant="outline" className="justify-self-start" disabled={!custom.length} onClick={addCustom}>
          Add these days
        </Button>
      </fieldset>
      <Field id="op-max" label="Customer can take up to">
        <Input id="op-max" type="number" inputMode="numeric" step={1} min={1} max={12} required value={maxCount} onChange={(e) => setMaxCount(e.target.value)} />
      </Field>
    </FormDialog>
  );
}
