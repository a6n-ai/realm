import { EmptyState } from "@foundry/ui/admin/empty-state";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { FormError } from "@foundry/ui/admin/form-error";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { ResponsiveDialog } from "@foundry/ui/admin/responsive-dialog";
import { Button } from "@foundry/ui/admin/button";
import { Input } from "@foundry/ui/admin/input";
import { toast } from "@foundry/ui/admin/toast";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { CalendarOffIcon, PlusIcon } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Field } from "../../../../components/customers/forms";
import { errorText } from "../../../../lib/error-copy";
import { formatDay, fromIso } from "../../../../lib/plan-builder";
import { addHolidayFn, deliverySettingsFn, removeHolidayFn } from "../../../../lib/settings/settings.fns";

export const Route = createFileRoute("/app/staff/settings/holidays")({
  loader: () => deliverySettingsFn(),
  pendingComponent: () => <ListSkeleton />,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: HolidaysPage,
});

const day = (iso: string) => formatDay(fromIso(iso));

function HolidaysPage() {
  const data = Route.useLoaderData();
  const refresh = useRefresh();
  const [adding, setAdding] = useState(false);
  if (!data) return <DeniedState />;
  return (
    <>
    <section aria-label="Holidays" className="grid gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Days with no delivery, on top of the weekdays that never deliver.</p>
        {data.canUpdate ? (
          <Button variant="outline" onClick={() => setAdding(true)} prefix={<PlusIcon />}>
            Add holiday
          </Button>
        ) : null}
      </div>
      <Panel flush>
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

      {adding ? <HolidayDialog today={new Intl.DateTimeFormat("en-CA", { timeZone: data.general.timeZone }).format(new Date())} onClose={() => setAdding(false)} /> : null}
    </>
  );
}

function useRefresh() {
  const router = useRouter();
  return () => router.invalidate();
}

async function removeHoliday(id: string) {
  const res = await removeHolidayFn({ data: { id } });
  if (res.ok) toast.success("Holiday removed");
  else toast.error("Holiday not found.");
}

function HolidayDialog({ today, onClose }: { today: string; onClose: () => void }) {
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
    <ResponsiveDialog open onOpenChange={(o) => !o && onClose()} title="Add holiday" description="No deliveries on this date. Booked deliveries move to the end of their order, and those customers are emailed.">
      <form onSubmit={submit} className="grid gap-4">
        <Field id="hol-date" label="Date">
          <Input id="hol-date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field id="hol-name" label="Name">
          <Input id="hol-name" required maxLength={80} placeholder="National Day" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        {date === today ? (
          <p role="alert" className="text-sm text-destructive">
            This is today. Today&apos;s meals move to the end of each order, so do not add it if they are already delivered.
          </p>
        ) : null}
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
