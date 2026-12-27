import { Button } from "@foundry/ui/admin/button";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { Input } from "@foundry/ui/admin/input";
import { Label } from "@foundry/ui/admin/label";
import { PageLoading } from "@foundry/navigation/page-loading";
import { Pager } from "@foundry/ui/admin/pager";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { runAction } from "@foundry/ui/admin/run-action";
import { Toggle } from "@foundry/ui/admin/toggle";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { ArrowDownIcon, ArrowUpIcon, CheckIcon, PencilIcon, PlusIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { Choice, Field } from "../../../../../components/customers/forms";
import { FormDialog } from "../../../../../components/page/form-dialog";
import { HowItWorks } from "../../../../../components/page/how-it-works";
import { ListToolbar } from "../../../../../components/page/list-toolbar";
import { filterRows, listSearch, usePaged } from "../../../../../components/page/paging";
import { ActionButton, StatusBadge } from "../../../../../components/page/row-actions";
import { PeriodPicker } from "../../../../../components/subscribe/period-picker";
import { movePeriodFn, orderPeriodsFn, savePeriodFn, setPeriodActiveFn } from "../../../../../lib/delivery-options/delivery-options.fns";
import { savePeriodSchema } from "../../../../../lib/delivery-options/schemas";
import { errorText } from "../../../../../lib/error-copy";
import { DAY_SET_PRESETS, daySetLabel, defaultPick, lengthLabel, MAX_PLAN_DAYS, type OrderPeriod, type PeriodPick, type PeriodUnit, setKey } from "../../../../../lib/order-periods/period";
import { sortedWeekdays, WEEKDAY_CODES, type WeekdayCode } from "../../../../../lib/rules";
import { WEEKDAYS } from "../../../../../lib/settings/schemas";

export const Route = createFileRoute("/app/staff/kitchen/catalog/order-periods")({
  validateSearch: (s: Record<string, unknown>) => listSearch(s, "status", "unit"),
  loader: () => orderPeriodsFn(),
  pendingComponent: OrderPeriodsLoading,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: OrderPeriodsPage,
});

function OrderPeriodsLoading() {
  return (
    <div className="grid gap-2">
      <ListToolbar placeholder="Search order periods" />
      <PageLoading layout="list" className="px-4 pb-4" />
    </div>
  );
}

function OrderPeriodsPage() {
  const data = Route.useLoaderData();
  const router = useRouter();
  const [editing, setEditing] = useState<OrderPeriod | "new" | null>(null);
  const [pick, setPick] = useState<Partial<PeriodPick>>({});
  const [pending, setPending] = useState(false);
  const search = Route.useSearch();
  const paged = usePaged(
    filterRows(data?.periods ?? [], search, (p) => [p.label], {
      status: (p, v) => p.active === (v === "on"),
      unit: (p, v) => p.unit === v,
    }),
  );
  if (!data) return <DeniedState />;

  const { periods } = data;
  const onSale = periods.filter((p) => p.active);
  const preview = defaultPick(onSale, pick);
  // Moving a row means nothing while some periods are out of sight.
  const narrowed = Boolean(search.q || search.status || search.unit);
  const act = async (run: () => Promise<unknown>, done: string) => {
    setPending(true);
    await runAction(run, done, () => router.invalidate(), errorText);
    setPending(false);
  };

  return (
    <>
      <div className="pb-2">
        <HowItWorks>
          <ul>
            <li>An order period is how long a customer subscribes: a number of days or weeks, or Custom, where the customer picks the first and last day.</li>
            <li>Delivery days are the groups of days a customer can choose from, such as Mon–Fri. Most per order is how many lengths a customer can buy at once, for example 1 to 4 weeks.</li>
            <li>Only periods that are on sale are shown to customers, in the order of this list. What customers see shows how they get them.</li>
            <li>The discount a period gives is set in Discounts, not here.</li>
          </ul>
        </HowItWorks>
      </div>
      <ListToolbar
        placeholder="Search order periods"
        facets={[
          { key: "status", label: "On sale", options: [{ value: "on", label: "On sale" }, { value: "off", label: "Off sale" }] },
          { key: "unit", label: "Length in", options: [...UNITS] },
        ]}
      >
        {data.canUpdate ? (
          <Button prefix={<PlusIcon />} onClick={() => setEditing("new")}>
            New period
          </Button>
        ) : null}
      </ListToolbar>
      <div className="grid min-w-0 items-start gap-6 2xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="grid min-w-0 gap-2">
        <Panel>
          <ResourceTable
            label="Order periods"
            rows={paged.rows}
            offset={paged.offset}
            rowKey={(p) => p.id}
            empty={periods.length ? "No order period matches that search." : "No order periods yet. Plans are not on sale until you add one."}
            columns={[
              { header: "Name", kind: "name", cell: (p) => p.label },
              { header: "Length", cell: (p) => lengthLabel(p) },
              { header: "Days", secondary: true, cell: (p) => p.daySets.map(daySetLabel).join(" or ") },
              { header: "Up to", numeric: true, secondary: true, cell: (p) => (p.unit === "custom" ? "—" : p.maxCount) },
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
                        <ActionButton tip="Move up" aria-label={`Move ${p.label} up`} disabled={pending || narrowed || at === 0} onClick={() => void act(() => movePeriodFn({ data: { id: p.id, direction: "up" } }), "Order saved")}>
                          <ArrowUpIcon />
                        </ActionButton>
                        <ActionButton tip="Move down" aria-label={`Move ${p.label} down`} disabled={pending || narrowed || at === periods.length - 1} onClick={() => void act(() => movePeriodFn({ data: { id: p.id, direction: "down" } }), "Order saved")}>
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
        <Pager page={paged.page} pages={paged.pages} />
        </div>
        <section aria-label="Customer preview" className="mx-4 grid gap-4 rounded-lg border bg-card p-4">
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
  { value: "custom", label: "Custom (customer picks dates)" },
] as const;

function PeriodDialog({ period, onClose }: { period: OrderPeriod | null; onClose: () => void }) {
  const [label, setLabel] = useState(period?.label ?? "");
  const [days, setDays] = useState(String(period?.days ?? 1));
  const [unit, setUnit] = useState<PeriodUnit>(period?.unit ?? "weeks");
  const [sets, setSets] = useState<string[]>(() => period?.daySets.map(setKey) ?? [setKey(DAY_SET_PRESETS[0].codes)]);
  const [maxCount, setMaxCount] = useState(String(period?.maxCount ?? 1));
  const [custom, setCustom] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  const dated = unit === "custom";
  // Custom dates have their own starting minimum, and another unit starts again at one.
  const changeUnit = (next: PeriodUnit) => {
    if ((next === "custom") !== dated) setDays(next === "custom" ? "6" : "1");
    setUnit(next);
  };

  const presets = DAY_SET_PRESETS.map((p) => setKey(p.codes));
  const offered = [...presets, ...sets.filter((s) => !presets.includes(s))];
  const toggle = (key: string, on: boolean) => setSets((all) => (on ? [...all, key] : all.filter((s) => s !== key)));
  const addCustom = () => {
    const key = setKey(custom);
    setSets((all) => (all.includes(key) ? all : [...all, key]));
    setCustom([]);
    setPicking(false);
  };

  const save = async () => {
    if (!sets.length) return { ok: false as const, code: "invalid", message: "Pick at least one set of days." };
    // Shortest week first: the first set is the one a customer starts on.
    const daySets = sets.map((s) => sortedWeekdays(s.split(","))).sort((a, b) => a.length - b.length);
    const data = { id: period?.id, label, days: Number(days), unit, daySets, maxCount: dated ? 1 : Number(maxCount) };
    // The server's refusal carries no text, so say why here.
    const checked = savePeriodSchema.safeParse(data);
    if (!checked.success) return { ok: false as const, code: "invalid", message: checked.error.issues[0].message };
    const res = await savePeriodFn({ data });
    if (!res.ok && res.code === "one_custom") return { ...res, message: "You already have a custom period. Edit that one." };
    return !res.ok && res.code === "duplicate" ? { ...res, message: "Another period has this name." } : res;
  };

  return (
    <FormDialog title={period ? `Edit ${period.label}` : "New period"} description="Orders already made keep the days they were sold with." run={save} success="Period saved" onClose={onClose}>
      <Field id="op-name" label="Name">
        <Input id="op-name" required maxLength={40} placeholder="Monthly" value={label} onChange={(e) => setLabel(e.target.value)} />
      </Field>
      <div className={dated ? "grid gap-4 sm:grid-cols-2" : "grid gap-4 sm:grid-cols-3"}>
        <Field id="op-length" label={dated ? "Fewest delivery days" : "Length"}>
          <Input id="op-length" type="number" inputMode="numeric" step={1} min={1} max={dated ? MAX_PLAN_DAYS : 52} required value={days} onChange={(e) => setDays(e.target.value)} />
        </Field>
        <Field id="op-unit" label="Unit">
          <Choice id="op-unit" value={unit} options={UNITS} onChange={changeUnit} placeholder="Unit" />
        </Field>
        {dated ? null : (
          <Field id="op-max" label="Most per order">
            <Input id="op-max" type="number" inputMode="numeric" step={1} min={1} max={12} required value={maxCount} onChange={(e) => setMaxCount(e.target.value)} />
          </Field>
        )}
      </div>
      {dated ? null : (
        <p className="-mt-2 text-xs text-muted-foreground">
          {Number(maxCount) > 1 ? `Customers pick 1 to ${maxCount}, so up to ${Number(days) * Number(maxCount)} ${unit} in one order.` : `Customers get ${days} ${unit}, with no quantity to pick.`}
        </p>
      )}
      <div role="group" aria-labelledby="op-days" className="grid gap-2">
        <Label id="op-days">Delivery days a customer can pick</Label>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {offered.map((key) => {
            const on = sets.includes(key);
            const name = daySetLabel(key.split(","));
            // A group the owner added is removed outright; a preset is only switched off.
            const added = !presets.includes(key);
            return (
              <Button key={key} type="button" variant={on ? "default" : "outline"} aria-pressed={added ? undefined : on} aria-label={added ? `Remove ${name}` : undefined} onClick={() => toggle(key, !on)} prefix={on && !added ? <CheckIcon /> : undefined} suffix={added ? <XIcon /> : undefined}>
                {name}
              </Button>
            );
          })}
        </div>
        {picking ? (
          <div className="grid gap-3 rounded-lg border border-border p-3">
            <div className="grid grid-cols-7 gap-1">
              {sortedWeekdays(WEEKDAY_CODES).map((code: WeekdayCode) => {
                const on = custom.includes(code);
                const name = WEEKDAYS[WEEKDAY_CODES.indexOf(code)];
                return (
                  <Button key={code} type="button" variant={on ? "default" : "outline"} className="min-w-0 px-0" aria-label={name} aria-pressed={on} onClick={() => setCustom((d) => (on ? d.filter((x) => x !== code) : [...d, code]))}>
                    {name.slice(0, 3)}
                  </Button>
                );
              })}
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => { setCustom([]); setPicking(false); }}>Close</Button>
              <Button type="button" variant="outline" disabled={!custom.length} onClick={addCustom}>Add group</Button>
            </div>
          </div>
        ) : (
          <Button type="button" variant="ghost" className="justify-self-start" onClick={() => setPicking(true)} prefix={<PlusIcon />}>
            Add day group
          </Button>
        )}
      </div>
    </FormDialog>
  );
}
