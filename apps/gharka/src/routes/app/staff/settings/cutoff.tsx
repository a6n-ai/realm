import { EmptyState } from "@foundry/ui/admin/empty-state";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { FormError } from "@foundry/ui/admin/form-error";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { Pager } from "@foundry/ui/admin/pager";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { ResponsiveDialog } from "@foundry/ui/admin/responsive-dialog";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { SettingsCard } from "@foundry/ui/admin/settings-card";
import { Button } from "@foundry/ui/admin/button";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { Input } from "@foundry/ui/admin/input";
import { Label } from "@foundry/ui/admin/label";
import { toast } from "@foundry/ui/admin/toast";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { PlusIcon, TimerResetIcon } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Field } from "../../../../components/customers/forms";
import { LINK } from "../../../../components/link-class";
import { ListToolbar } from "../../../../components/page/list-toolbar";
import { filterRows, listSearch, usePaged } from "../../../../components/page/paging";
import { hourLabel } from "../../../../lib/clock";
import { errorText } from "../../../../lib/error-copy";
import { formatDay, fromIso } from "../../../../lib/plan-builder";
import { WEEKDAYS } from "../../../../lib/settings/schemas";
import { cancelCutoffChangeFn, createCutoffChangeFn, deliverySettingsFn, saveGeneralFn } from "../../../../lib/settings/settings.fns";

export const Route = createFileRoute("/app/staff/settings/cutoff")({
  validateSearch: (s: Record<string, unknown>) => listSearch(s, "end"),
  loader: () => deliverySettingsFn(),
  pendingComponent: () => (
    <div className="grid gap-2">
      {/* The settings page already pads its content; the toolbar pads itself too. */}
      <div className="-mx-4">
        <ListToolbar placeholder="Search cutoff changes" />
      </div>
      <ListSkeleton />
    </div>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: CutoffPage,
});

const day = (iso: string) => formatDay(fromIso(iso));
const ZONES = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : ["Asia/Dubai"];

function CutoffPage() {
  const data = Route.useLoaderData();
  const refresh = useRefresh();
  const [adding, setAdding] = useState(false);
  const search = Route.useSearch();
  const paged = usePaged(
    filterRows(data?.changes ?? [], search, (c) => [day(c.fromDate), c.untilDate ? day(c.untilDate) : "Until cancelled", hourLabel(c.hour)], {
      end: (c, v) => Boolean(c.untilDate) === (v === "dated"),
    }),
  );
  if (!data) return <DeniedState />;
  return (
    <>
      <GeneralCard general={data.general} frequencyDays={data.frequencyDays} canUpdate={data.canUpdate} />

    <section aria-label="Cutoff changes" className="grid gap-2">
      <p className="text-sm text-muted-foreground">Close certain delivery dates at another hour than the base cutoff.</p>
      <div className="-mx-4">
        <ListToolbar placeholder="Search cutoff changes" facets={[{ key: "end", label: "End", options: [{ value: "dated", label: "Has an end date" }, { value: "open", label: "Until cancelled" }] }]}>
          {data.canUpdate ? (
            <Button variant="outline" onClick={() => setAdding(true)} prefix={<PlusIcon />}>
              New cutoff change
            </Button>
          ) : null}
        </ListToolbar>
      </div>
      <Panel flush>
        <ResourceTable
          label="Cutoff changes"
          rows={paged.rows}
          offset={paged.offset}
          rowKey={(c) => c.id}
          rowLabel={(c) => `${day(c.fromDate)}`}
          menu={(c) => [{ label: "Cancel change", onSelect: () => void cancelChange(c.id).then(refresh), hidden: !data.canUpdate }]}
          empty={data.changes.length ? "No cutoff change matches that search." : <EmptyState icon={TimerResetIcon} title="No cutoff changes" description="Every delivery date closes at the base cutoff." />}
          columns={[
            { header: "From", cell: (c) => day(c.fromDate) },
            { header: "Until", cell: (c) => (c.untilDate ? day(c.untilDate) : "Until cancelled") },
            { header: "Cutoff", numeric: true, cell: (c) => hourLabel(c.hour) },
          ]}
        />
      </Panel>
      <div className="-mx-4 empty:hidden">
        <Pager page={paged.page} pages={paged.pages} />
      </div>
    </section>

      {adding ? <ChangeDialog onClose={() => setAdding(false)} /> : null}
    </>
  );
}

function useRefresh() {
  const router = useRouter();
  return () => router.invalidate();
}

function GeneralCard({ general, frequencyDays, canUpdate }: { general: { timeZone: string; deliveryDays: readonly number[]; cutoffHour: number }; frequencyDays: string | null; canUpdate: boolean }) {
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
    <form onSubmit={save}>
      <SettingsCard
        title={frequencyDays ? "Cutoff" : "Delivery days and cutoff"}
        description="Orders for a delivery day close at the cutoff hour the evening before."
        footer={<FormError error={error} />}
        action={canUpdate ? <Button type="submit" disabled={pending}>Save</Button> : undefined}
      >
        <div className="grid gap-4">
          {frequencyDays ? (
            <p className="text-sm text-muted-foreground">
              Delivers {frequencyDays}, set by the frequencies in{" "}
              <ConsoleLink to="/app/staff/kitchen/catalog/delivery" className={LINK}>
                Delivery settings
              </ConsoleLink>
              .
            </p>
          ) : (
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
          )}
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
