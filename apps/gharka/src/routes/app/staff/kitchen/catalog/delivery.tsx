import { EmptyState } from "@foundry/ui/admin/empty-state";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { SearchTabs } from "@foundry/ui/admin/search-tabs";
import { Button } from "@foundry/ui/admin/button";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { Input } from "@foundry/ui/admin/input";
import { Label } from "@foundry/ui/admin/label";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { CalendarDaysIcon, PlusIcon, TruckIcon } from "lucide-react";
import { useState } from "react";
import { Field } from "../../../../../components/customers/forms";
import { FormDialog } from "../../../../../components/page/form-dialog";
import { RowActions, StatusBadge } from "../../../../../components/page/row-actions";
import { deliveryOptionsFn, saveDurationFn, saveFrequencyFn, setOptionActiveFn } from "../../../../../lib/delivery-options/delivery-options.fns";
import type { Duration, Frequency } from "../../../../../lib/delivery-options/service";
import { errorText } from "../../../../../lib/error-copy";
import { DURATIONS } from "../../../../../lib/plan-builder";
import { dayNumbers, DEFAULT_RULES, deliveryDaysLabel, sortedWeekdays, WEEKDAY_CODES, type WeekdayCode } from "../../../../../lib/rules";
import { WEEKDAYS } from "../../../../../lib/settings/schemas";

export const Route = createFileRoute("/app/staff/kitchen/catalog/delivery")({
  validateSearch: (s: Record<string, unknown>): { tab?: "durations" } => ({ tab: s.tab === "durations" ? "durations" : undefined }),
  loader: () => deliveryOptionsFn(),
  pendingComponent: () => (
    <div className="grid gap-2">
      <DeliveryHead />
      <ListSkeleton />
    </div>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: DeliveryPage,
});

const duplicateText = (what: string) => (res: { ok: true; id: string } | { ok: false; code: string }) =>
  res.ok || res.code !== "duplicate" ? res : { ...res, message: `That ${what} is already in the list.` };
const daysText = (codes: readonly string[]) => deliveryDaysLabel({ ...DEFAULT_RULES, deliveryDays: dayNumbers(codes) });

function DeliveryHead() {
  return (
    <SearchTabs
      param="tab"
      tabs={[
        { value: "frequencies", label: "Frequencies" },
        { value: "durations", label: "Duration packages" },
      ]}
    />
  );
}

function DeliveryPage() {
  const data = Route.useLoaderData();
  const { tab } = Route.useSearch();
  if (!data) return <DeniedState />;
  return (
    <div className="grid gap-2 pb-8">
      <DeliveryHead />
      {tab === "durations" ? <Durations rows={data.durations} canUpdate={data.canUpdate} /> : <Frequencies rows={data.frequencies} canUpdate={data.canUpdate} />}
    </div>
  );
}

function Head({ text, add, onAdd }: { text: string; add: string | null; onAdd: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-4">
      <p className="text-sm text-muted-foreground">{text}</p>
      {add ? (
        <Button variant="outline" prefix={<PlusIcon />} onClick={onAdd}>
          {add}
        </Button>
      ) : null}
    </div>
  );
}

function Frequencies({ rows, canUpdate }: { rows: Frequency[]; canUpdate: boolean }) {
  const [editing, setEditing] = useState<Frequency | "new" | null>(null);
  return (
    <>
      <Head text="Which weekdays a plan delivers. With none active, the kitchen's days on the Cutoff page apply." add={canUpdate ? "Add frequency" : null} onAdd={() => setEditing("new")} />
      <Panel>
        <ResourceTable
          label="Frequencies"
          rows={rows}
          offset={0}
          rowKey={(f) => f.id}
          rowLabel={(f) => f.name}
          empty={<EmptyState icon={TruckIcon} title="No frequencies" description="Orders deliver on all the kitchen's days." />}
          columns={[
            { header: "Name", kind: "name", cell: (f) => f.name },
            { header: "Days", cell: (f) => daysText(f.weekdays) },
            { header: "Status", cell: (f) => <StatusBadge active={f.active} /> },
            ...(canUpdate
              ? [{ header: "Actions", cell: (f: Frequency) => <RowActions noun="frequency" active={f.active} onEdit={() => setEditing(f)} setActive={(active) => setOptionActiveFn({ data: { kind: "frequency", id: f.id, active } })} /> }]
              : []),
          ]}
        />
      </Panel>
      {editing ? <FrequencyDialog frequency={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function FrequencyDialog({ frequency, onClose }: { frequency: Frequency | null; onClose: () => void }) {
  const [name, setName] = useState(frequency?.name ?? "");
  const [days, setDays] = useState<string[]>(frequency?.weekdays ?? []);
  return (
    <FormDialog
      title={frequency ? `Edit ${frequency.name}` : "Add frequency"}
      description="Orders already made keep the days they were sold with."
      run={async () => duplicateText("name")(await saveFrequencyFn({ data: { id: frequency?.id, name, weekdays: sortedWeekdays(days) } }))}
      success="Frequency saved"
      onClose={onClose}
    >
      <Field id="frq-name" label="Name">
        <Input id="frq-name" required maxLength={64} placeholder="Monday to Friday" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <fieldset className="grid gap-2">
        <legend className="text-sm font-medium">Delivery days</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {sortedWeekdays(WEEKDAY_CODES).map((code: WeekdayCode) => (
            <Label key={code} className="flex items-center gap-2 text-sm font-normal">
              <Checkbox checked={days.includes(code)} onCheckedChange={(v) => setDays((d) => (v === true ? [...d, code] : d.filter((x) => x !== code)))} />
              {WEEKDAYS[WEEKDAY_CODES.indexOf(code)]}
            </Label>
          ))}
        </div>
      </fieldset>
    </FormDialog>
  );
}

function Durations({ rows, canUpdate }: { rows: Duration[]; canUpdate: boolean }) {
  const [editing, setEditing] = useState<Duration | "new" | null>(null);
  return (
    <>
      <Head text={`The lengths New order offers, in delivery days. With none active it offers ${DURATIONS.map((d) => d.days).join(", ")}.`} add={canUpdate ? "Add duration" : null} onAdd={() => setEditing("new")} />
      <Panel>
        <ResourceTable
          label="Duration packages"
          rows={rows}
          offset={0}
          rowKey={(d) => d.id}
          rowLabel={(d) => `${d.days} days`}
          empty={<EmptyState icon={CalendarDaysIcon} title="No duration packages" description="New order offers the standard lengths." />}
          columns={[
            { header: "Delivery days", kind: "name", cell: (d) => d.days },
            { header: "Name", cell: (d) => d.label ?? "-" },
            { header: "Status", cell: (d) => <StatusBadge active={d.active} /> },
            ...(canUpdate
              ? [{ header: "Actions", cell: (d: Duration) => <RowActions noun="duration" active={d.active} onEdit={() => setEditing(d)} setActive={(active) => setOptionActiveFn({ data: { kind: "duration", id: d.id, active } })} /> }]
              : []),
          ]}
        />
      </Panel>
      {editing ? <DurationDialog duration={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function DurationDialog({ duration, onClose }: { duration: Duration | null; onClose: () => void }) {
  const [days, setDays] = useState(String(duration?.days ?? 26));
  const [name, setName] = useState(duration?.label ?? "");
  return (
    <FormDialog
      title={duration ? "Edit duration" : "Add duration"}
      run={async () => duplicateText("length")(await saveDurationFn({ data: { id: duration?.id, days: Number(days), label: name } }))}
      success="Duration saved"
      onClose={onClose}
    >
      <Field id="dur-name" label="Name">
        <Input id="dur-name" maxLength={40} placeholder="2 weeks" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field id="dur-days" label="Delivery days">
        <Input id="dur-days" type="number" inputMode="numeric" min={1} max={312} step={1} required value={days} onChange={(e) => setDays(e.target.value)} />
      </Field>
    </FormDialog>
  );
}
