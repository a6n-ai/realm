import { EmptyState } from "@foundry/console/empty-state";
import { DeniedState, ErrorState } from "@foundry/console/error-state";
import { FormError } from "@foundry/console/form-error";
import { ListSkeleton } from "@foundry/console/list-skeleton";
import { ResourceTable } from "@foundry/console/resource-table";
import { Button } from "@foundry/ui/button";
import { Checkbox } from "@foundry/ui/checkbox";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { toast } from "@foundry/ui/toast";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { CalendarOffIcon, PlusIcon, TimerResetIcon } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Field } from "../../../../../components/customers/forms";
import { SettingsCard } from "../../../../../components/page/settings-card";
import { Panel } from "../../../../../components/page/panel";
import { ResponsiveDialog } from "../../../../../components/responsive-dialog";
import { hourLabel } from "../../../../../lib/clock";
import { errorText } from "../../../../../lib/error-copy";
import { formatDay, fromIso } from "../../../../../lib/plan-builder";
import { WEEKDAYS } from "../../../../../lib/settings/schemas";
import {
  addHolidayFn,
  cancelCutoffChangeFn,
  createCutoffChangeFn,
  deliverySettingsFn,
  removeHolidayFn,
  saveGeneralFn,
} from "../../../../../lib/settings/settings.fns";

export const Route = createFileRoute("/app/staff/kitchen/catalog/delivery")({
  loader: () => deliverySettingsFn(),
  pendingComponent: () => <ListSkeleton />,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: DeliveryPage,
});

const day = (iso: string) => formatDay(fromIso(iso));
const ZONES = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : ["Asia/Dubai"];

function DeliveryPage() {
  const data = Route.useLoaderData();
  const refresh = useRefresh();
  const [adding, setAdding] = useState<"change" | "holiday" | null>(null);
  if (!data) return <DeniedState />;
  return (
    <div className="grid gap-4 pb-8">
      <GeneralCard general={data.general} canUpdate={data.canUpdate} />

      <section aria-label="Cutoff changes" className="grid gap-2">
        <div className="flex items-center justify-between gap-2 px-4">
          <p className="text-sm text-muted-foreground">Close certain delivery dates at another hour than the base cutoff.</p>
          {data.canUpdate ? (
            <Button variant="outline" onClick={() => setAdding("change")}>
              <PlusIcon /> New cutoff change
            </Button>
          ) : null}
        </div>
        <Panel>
          <ResourceTable
            label="Cutoff changes"
            rows={data.changes}
            rowKey={(c) => c.id}
            rowLabel={(c) => `${day(c.fromDate)}`}
            menu={(c) => [{ label: "Cancel change", onSelect: () => void cancelChange(c.id).then(refresh), hidden: !data.canUpdate }]}
            empty={<EmptyState icon={TimerResetIcon} title="No cutoff changes" description="Every delivery date closes at the base cutoff." />}
            columns={[
              { header: "From", cell: (c) => day(c.fromDate) },
              { header: "Until", cell: (c) => (c.untilDate ? day(c.untilDate) : "Until cancelled") },
              { header: "Cutoff", numeric: true, cell: (c) => hourLabel(c.hour) },
            ]}
          />
        </Panel>
      </section>

      <section aria-label="Holidays" className="grid gap-2">
        <div className="flex items-center justify-between gap-2 px-4">
          <p className="text-sm text-muted-foreground">Days with no delivery, on top of the weekdays that never deliver.</p>
          {data.canUpdate ? (
            <Button variant="outline" onClick={() => setAdding("holiday")}>
              <PlusIcon /> Add holiday
            </Button>
          ) : null}
        </div>
        <Panel>
          <ResourceTable
            label="Holidays"
            rows={data.holidays}
            rowKey={(h) => h.id}
            rowLabel={(h) => h.name}
            menu={(h) => [{ label: "Remove", onSelect: () => void removeHoliday(h.id).then(refresh), hidden: !data.canUpdate }]}
            empty={<EmptyState icon={CalendarOffIcon} title="No holidays" description="Add the days the kitchen is closed." />}
            columns={[
              { header: "Date", cell: (h) => day(h.date) },
              { header: "Name", kind: "name", cell: (h) => h.name },
            ]}
          />
        </Panel>
      </section>

      {adding === "change" ? <ChangeDialog onClose={() => setAdding(null)} /> : null}
      {adding === "holiday" ? <HolidayDialog onClose={() => setAdding(null)} /> : null}
    </div>
  );
}

function useRefresh() {
  const router = useRouter();
  return () => router.invalidate();
}

function GeneralCard({ general, canUpdate }: { general: { timeZone: string; deliveryDays: readonly number[]; cutoffHour: number }; canUpdate: boolean }) {
  const refresh = useRefresh();
  const [days, setDays] = useState<number[]>([...general.deliveryDays]);
  const [hour, setHour] = useState(String(general.cutoffHour));
  const [timeZone, setTimeZone] = useState(general.timeZone);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      await saveGeneralFn({ data: { timeZone, deliveryDays: days, cutoffHour: Number(hour) } });
      toast.success("Delivery settings saved");
      await refresh();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={save} className="px-4">
      <SettingsCard
        title="Delivery days and cutoff"
        description="Orders for a delivery day close at the cutoff hour the evening before."
        footer={<FormError error={error} />}
        action={canUpdate ? <Button type="submit" disabled={pending}>Save</Button> : undefined}
      >
        <div className="grid gap-4">
          <fieldset className="grid gap-2">
            <legend className="text-sm font-medium">Delivery days</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {WEEKDAYS.map((name, i) => (
                <Label key={name} className="flex items-center gap-2 text-sm font-normal">
                  <Checkbox
                    disabled={!canUpdate}
                    checked={days.includes(i)}
                    onCheckedChange={(v) => setDays((d) => (v === true ? [...d, i] : d.filter((x) => x !== i)))}
                  />
                  {name}
                </Label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="cutoff-hour" label="Base cutoff hour (0-23)">
              <Input id="cutoff-hour" type="number" inputMode="numeric" min={0} max={23} step={1} required disabled={!canUpdate} value={hour} onChange={(e) => setHour(e.target.value)} />
            </Field>
            <Field id="timezone" label="Timezone">
              <Input id="timezone" list="timezones" required disabled={!canUpdate} value={timeZone} onChange={(e) => setTimeZone(e.target.value)} />
              <datalist id="timezones">
                {ZONES.map((z) => (
                  <option key={z} value={z} />
                ))}
              </datalist>
            </Field>
          </div>
        </div>
      </SettingsCard>
    </form>
  );
}

async function cancelChange(id: string) {
  const res = await cancelCutoffChangeFn({ data: { id } });
  if (res.ok) toast.success("Cutoff change cancelled");
  else toast.error(res.code === "ended" ? "That change has already ended." : "Cutoff change not found.");
}

async function removeHoliday(id: string) {
  const res = await removeHolidayFn({ data: { id } });
  if (res.ok) toast.success("Holiday removed");
  else toast.error("Holiday not found.");
}

function ChangeDialog({ onClose }: { onClose: () => void }) {
  const refresh = useRefresh();
  const [fromDate, setFromDate] = useState("");
  const [untilDate, setUntilDate] = useState("");
  const [hour, setHour] = useState("18");
  const [notify, setNotify] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const res = await createCutoffChangeFn({ data: { fromDate, untilDate: untilDate || null, hour: Number(hour), notify } });
      if (!res.ok) {
        const open = "open" in res ? res.open : undefined;
        const text: Record<string, string> = {
          bad_range: "The last date is before the first date.",
          past: "The first date cannot be in the past.",
          closed: `That day is already past a cutoff. Start from ${open ? day(open) : "a later day"}.`,
          not_found: "Cutoff change not found.",
          ended: "That change has already ended.",
        };
        return setError(text[res.code] ?? errorText(new Error(res.code)));
      }
      toast.success("Cutoff change saved");
      await refresh();
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <ResponsiveDialog open onOpenChange={(o) => !o && onClose()} title="New cutoff change" description="Moves the cutoff for a run of delivery dates. Open deliveries in the range are updated.">
      <form onSubmit={submit} className="grid gap-4">
        <div className="grid grid-cols-2 gap-4">
          <Field id="chg-from" label="First delivery date">
            <Input id="chg-from" type="date" required value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          </Field>
          <Field id="chg-until" label="Last date (optional)">
            <Input id="chg-until" type="date" value={untilDate} onChange={(e) => setUntilDate(e.target.value)} />
          </Field>
        </div>
        <Field id="chg-hour" label="Cutoff hour (0-23)">
          <Input id="chg-hour" type="number" inputMode="numeric" min={0} max={23} step={1} required value={hour} onChange={(e) => setHour(e.target.value)} />
        </Field>
        <Label className="flex items-center gap-2 text-sm font-normal">
          <Checkbox checked={notify} onCheckedChange={(v) => setNotify(v === true)} /> Tell customers (the mail is not sent yet)
        </Label>
        <FormError error={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            Save change
          </Button>
        </div>
      </form>
    </ResponsiveDialog>
  );
}

function HolidayDialog({ onClose }: { onClose: () => void }) {
  const refresh = useRefresh();
  const [date, setDate] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const res = await addHolidayFn({ data: { date, name } });
      if (!res.ok) return setError(res.code === "duplicate" ? "That date is already a holiday." : "Holiday not found.");
      toast.success("Holiday added");
      await refresh();
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <ResponsiveDialog open onOpenChange={(o) => !o && onClose()} title="Add holiday" description="No deliveries on this date.">
      <form onSubmit={submit} className="grid gap-4">
        <Field id="hol-date" label="Date">
          <Input id="hol-date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field id="hol-name" label="Name">
          <Input id="hol-name" required maxLength={80} placeholder="National Day" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <FormError error={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            Add holiday
          </Button>
        </div>
      </form>
    </ResponsiveDialog>
  );
}
