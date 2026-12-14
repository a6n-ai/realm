import { Button } from "@foundry/ui/admin/button";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { FormError } from "@foundry/ui/admin/form-error";
import { Input } from "@foundry/ui/admin/input";
import { Label } from "@foundry/ui/admin/label";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { SettingsCard } from "@foundry/ui/admin/settings-card";
import { toast } from "@foundry/ui/admin/toast";
import { Toggle } from "@foundry/ui/admin/toggle";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { Field } from "../../../../components/customers/forms";
import { errorText } from "../../../../lib/error-copy";
import { WEEKDAYS } from "../../../../lib/settings/schemas";
import { saveSupportHoursFn, supportHoursFn } from "../../../../lib/settings/settings.fns";
import { parseSupportHours, type SupportHours, WEEK_ORDER } from "../../../../lib/tickets/hours";

export const Route = createFileRoute("/app/staff/settings/support-hours")({
  loader: () => supportHoursFn(),
  pendingComponent: () => <ListSkeleton />,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: SupportHoursPage,
});

type DayState = { open: boolean; from: string; to: string };

const initialDays = (hours: SupportHours): DayState[] =>
  hours.days.map((d) => (d ? { open: true, from: d.open, to: d.close } : { open: false, from: "09:00", to: "18:00" }));

function SupportHoursPage() {
  const data = Route.useLoaderData();
  if (!data) return <DeniedState />;
  return <SupportHoursForm hours={data.hours} timeZone={data.timeZone} canUpdate={data.canUpdate} />;
}

function SupportHoursForm({ hours, timeZone, canUpdate }: { hours: SupportHours; timeZone: string; canUpdate: boolean }) {
  const router = useRouter();
  const [days, setDays] = useState<DayState[]>(() => initialDays(hours));
  const [replyWithin, setReplyWithin] = useState(() => (hours.replyWithinHours == null ? "" : String(hours.replyWithinHours)));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const setDay = (index: number, patch: Partial<DayState>) =>
    setDays((cur) => cur.map((d, i) => (i === index ? { ...d, ...patch } : d)));

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    let parsed: SupportHours;
    try {
      parsed = parseSupportHours({
        days: days.map((d) => (d.open ? { open: d.from, close: d.to } : null)),
        replyWithinHours: replyWithin.trim() === "" ? null : Number(replyWithin),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Check the hours and try again.");
      return;
    }
    setPending(true);
    try {
      await saveSupportHoursFn({ data: parsed });
      toast.success("Support hours saved");
      await router.invalidate();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={save} noValidate>
      <SettingsCard
        title="Support hours"
        description={`Shown to customers on support pages. Times are in ${timeZone}. Leave every day closed to hide hours from customers.`}
        footer={<FormError error={error} />}
        action={canUpdate ? <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save"}</Button> : undefined}
      >
        <div className="grid gap-6">
          <div className="divide-y">
            {WEEK_ORDER.map((i) => {
              const d = days[i]!;
              return (
                <div key={i} className="grid gap-3 py-3 first:pt-0 last:pb-0 sm:grid-cols-[10rem_1fr] sm:items-center">
                  <Toggle
                    id={`support-day-${i}`}
                    direction="switch-first"
                    checked={d.open}
                    disabled={!canUpdate}
                    onCheckedChange={(on) => setDay(i, { open: on })}
                  >
                    {WEEKDAYS[i]}
                  </Toggle>
                  {d.open ? (
                    <div className="grid grid-cols-2 gap-3 sm:flex sm:items-center sm:gap-3">
                      <div className="grid gap-1">
                        <Label htmlFor={`support-open-${i}`} className="text-xs text-muted-foreground sm:sr-only">
                          {WEEKDAYS[i]} open
                        </Label>
                        <Input
                          id={`support-open-${i}`}
                          type="time"
                          disabled={!canUpdate}
                          value={d.from}
                          onChange={(e) => setDay(i, { from: e.target.value })}
                          className="w-full sm:w-36"
                        />
                      </div>
                      <span aria-hidden className="hidden text-sm text-muted-foreground sm:inline">
                        to
                      </span>
                      <div className="grid gap-1">
                        <Label htmlFor={`support-close-${i}`} className="text-xs text-muted-foreground sm:sr-only">
                          {WEEKDAYS[i]} close
                        </Label>
                        <Input
                          id={`support-close-${i}`}
                          type="time"
                          disabled={!canUpdate}
                          value={d.to}
                          onChange={(e) => setDay(i, { to: e.target.value })}
                          className="w-full sm:w-36"
                        />
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">Closed</p>
                  )}
                </div>
              );
            })}
          </div>
          <div className="border-t pt-4">
            <Field id="reply-within-hours" label="Reply within N hours">
              <Input
                id="reply-within-hours"
                type="number"
                inputMode="numeric"
                min={1}
                max={168}
                step={1}
                placeholder="Not set"
                disabled={!canUpdate}
                value={replyWithin}
                onChange={(e) => setReplyWithin(e.target.value)}
                aria-describedby="reply-within-hint"
                className="w-full sm:max-w-48"
              />
              <p id="reply-within-hint" className="text-xs text-muted-foreground">
                Whole hours from 1 to 168. Customers read it as a reply time during support hours. Leave empty to hide.
              </p>
            </Field>
          </div>
        </div>
      </SettingsCard>
    </form>
  );
}
