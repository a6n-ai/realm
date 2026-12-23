"use client";

import { useRouter } from "@/lib/web/navigation";
import { useState, useTransition } from "react";
import { toast } from "@foundry/ui/toast";
import { Button } from "@foundry/ui/button";
import { Skeleton } from "@foundry/ui/skeleton";
import { ResponsiveDialog, SectionCard } from "@/components/ds";
import { humanDate } from "@/lib/deliveries/view";
import { cutoffTime } from "@/lib/deliveries/view/cutoff";
import type { CutoffChangeView } from "@/lib/settings/cutoff-changes.service.types";
import { cancelCutoffChangeAction } from "./actions";
import { CutoffChangeDialog } from "./cutoff-change-dialog";
import { NotifySwitch } from "./notify-switch";

const TITLE = "Cutoff changes";
const SUBTITLE = "Another cutoff time from a delivery date, until a date or for good. You choose whether customers are told.";

const dates = (c: CutoffChangeView) =>
  !c.untilDate ? `Permanent, from ${humanDate(c.fromDate)}`
    : c.untilDate === c.fromDate ? `Temporary, ${humanDate(c.fromDate)}`
      : `Temporary, ${humanDate(c.fromDate)} to ${humanDate(c.untilDate)}`;

export function CutoffChangesCard({ changes, today }: { changes: CutoffChangeView[]; today: string }) {
  return (
    <SectionCard title={TITLE} subtitle={SUBTITLE} action={<CutoffChangeDialog today={today} />}>
      {changes.length === 0 ? (
        <p className="text-muted-foreground text-sm">No changes planned.</p>
      ) : (
        <ul className="divide-y">
          {changes.map((c) => <ChangeRow key={c.publicId} change={c} />)}
        </ul>
      )}
    </SectionCard>
  );
}

function ChangeRow({ change }: { change: CutoffChangeView }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [notify, setNotify] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const cancel = () =>
    start(async () => {
      setError(null);
      const res = await cancelCutoffChangeAction(change.publicId, notify);
      if ("error" in res) return setError(res.error);
      setOpen(false);
      toast.success(res.message ?? "Change cancelled");
      router.refresh();
    });

  return (
    <li className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <p className="text-sm font-medium tabular-nums">{cutoffTime(change.hour)} the day before</p>
        <p className="text-muted-foreground text-xs">{dates(change)}</p>
      </div>
      <ResponsiveDialog
        open={open}
        onOpenChange={(o) => { setOpen(o); if (o) { setNotify(true); setError(null); } }}
        trigger={<Button size="sm" variant="outline" aria-label={`Cancel change: ${cutoffTime(change.hour)}, ${dates(change)}`}>Cancel</Button>}
        title="Cancel this cutoff change?"
        description="Deliveries still open go back to the usual hour."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>Keep it</Button>
            <Button variant="destructive" disabled={pending} onClick={cancel}>{pending ? "Cancelling…" : "Cancel change"}</Button>
          </div>
        }
      >
        <div className="grid gap-2">
          <NotifySwitch id={`cut-cancel-notify-${change.publicId}`} checked={notify} onCheckedChange={setNotify} />
          <p className="text-muted-foreground text-xs">
            {notify ? "Customers get an email and an in-app notice that the usual cutoff time is back." : "Nobody is told."}
          </p>
          {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
        </div>
      </ResponsiveDialog>
    </li>
  );
}

export function CutoffChangesSkeleton() {
  return (
    <SectionCard title={TITLE} subtitle={SUBTITLE}>
      <Skeleton className="h-9 w-full" />
    </SectionCard>
  );
}
