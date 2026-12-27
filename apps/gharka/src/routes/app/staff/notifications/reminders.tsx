import { Button } from "@foundry/ui/admin/button";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { PageLoading } from "@foundry/navigation/page-loading";
import { Input } from "@foundry/ui/admin/input";
import { Label } from "@foundry/ui/admin/label";
import { Panel } from "@foundry/ui/admin/panel";
import { toast } from "@foundry/ui/admin/toast";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { refusalText } from "../../../../components/campaigns/refusal-text";
import { PageHeader } from "../../../../components/shell/page-header";
import { errorText } from "../../../../lib/error-copy";
import { remindersFn, saveRemindersFn } from "../../../../lib/notify/notify.fns";

const crumbs = [{ label: "Notifications", to: "/app/staff/notifications" }, { label: "Reminders" }];

export const Route = createFileRoute("/app/staff/notifications/reminders")({
  loader: () => remindersFn(),
  pendingComponent: () => (
    <>
      <PageHeader title="Reminders" crumbs={crumbs} />
      <PageLoading layout="form" className="px-4 pb-4" />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: RemindersPage,
});

type Row = { id: string; on: boolean; days: string; label: string; before: string; after: string; max: number };

function RemindersPage() {
  const data = Route.useLoaderData();
  if (!data) return <DeniedState />;
  return <Form key={`${data.settings.paymentDays}|${data.settings.renewalDays}`} initial={data.settings} canWrite={data.canWrite} />;
}

function Form({ initial, canWrite }: { initial: { paymentDays: number | null; renewalDays: number | null }; canWrite: boolean }) {
  const router = useRouter();
  const [pay, setPay] = useState({ on: initial.paymentDays !== null, days: String(initial.paymentDays ?? 2) });
  const [renew, setRenew] = useState({ on: initial.renewalDays !== null, days: String(initial.renewalDays ?? 3) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rows: (Row & { state: typeof pay; set: (v: typeof pay) => void })[] = [
    { id: "pay", state: pay, set: setPay, on: pay.on, days: pay.days, label: "Remind customers who have not paid", before: "Send it", after: "days after the order is booked, while the plan is still running.", max: 60 },
    { id: "renew", state: renew, set: setRenew, on: renew.on, days: renew.days, label: "Remind customers to renew", before: "Send it", after: "days before the last delivery, if they have no later plan.", max: 30 },
  ];

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const r = await saveRemindersFn({
        data: {
          paymentDays: pay.on ? Number(pay.days) : null,
          renewalDays: renew.on ? Number(renew.days) : null,
        },
      });
      if (!r.ok) return setError(refusalText(r));
      toast.success("Reminders saved");
      await router.invalidate();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Reminders" crumbs={crumbs} />
      <p className="px-4 pb-4 text-sm text-muted-foreground">Reminders are off until you turn them on. Each customer gets at most one of each kind per order. You can change the wording under Templates.</p>
      <form
        className="grid gap-4 pb-8"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Panel>
          <div className="grid divide-y">
            {rows.map((r) => (
              <div key={r.id} className="grid gap-3 p-4">
                <div className="flex items-center gap-2">
                  <Checkbox id={`${r.id}-on`} checked={r.on} disabled={!canWrite} onCheckedChange={(v) => r.set({ ...r.state, on: v === true })} />
                  <Label htmlFor={`${r.id}-on`}>{r.label}</Label>
                </div>
                <div className="flex flex-wrap items-center gap-2 pl-6 text-sm text-muted-foreground">
                  <span>{r.before}</span>
                  <Input
                    aria-label={`${r.label}: days`}
                    className="w-20"
                    type="number"
                    min={1}
                    max={r.max}
                    required={r.on}
                    disabled={!canWrite || !r.on}
                    value={r.days}
                    onChange={(e) => r.set({ ...r.state, days: e.target.value })}
                  />
                  <span>{r.after}</span>
                </div>
              </div>
            ))}
          </div>
        </Panel>
        {error ? (
          <p role="alert" className="px-4 text-sm text-destructive">
            {error}
          </p>
        ) : null}
        {canWrite ? (
          <div className="flex justify-end px-4">
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save reminders"}
            </Button>
          </div>
        ) : null}
      </form>
    </>
  );
}
