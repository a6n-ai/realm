"use client";

import { useRouter } from "@/lib/web/navigation";
import { useState, useTransition } from "react";
import { toast } from "@foundry/ui/toast";
import { Button } from "@foundry/ui/button";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { ResponsiveDialog } from "@/components/ds";
import { DateInput } from "@/components/dashboard/date-fields";
import { cutoffTime } from "@/lib/deliveries/view/cutoff";
import { cutoffMessage } from "@/lib/settings/cutoff-notice";
import { createCutoffChangeAction } from "./actions";
import { NotifySwitch } from "./notify-switch";

export function CutoffChangeDialog({ today }: { today: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [hour, setHour] = useState("");
  const [from, setFrom] = useState("");
  const [until, setUntil] = useState("");
  const [notify, setNotify] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const parsed = Number(hour);
  const hourOk = hour !== "" && Number.isInteger(parsed) && parsed >= 0 && parsed <= 23;

  const submit = () =>
    start(async () => {
      setError(null);
      const res = await createCutoffChangeAction({ fromDate: from, untilDate: until || undefined, hour: parsed, notify });
      if ("error" in res) return setError(res.error);
      setOpen(false);
      toast.success(res.message ?? "Cutoff change saved");
      router.refresh();
    });

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) { setHour(""); setFrom(""); setUntil(""); setNotify(true); setError(null); }
      }}
      trigger={<Button size="sm">Change cutoff</Button>}
      title="Change cutoff"
      description="Deliveries already past their cutoff do not change."
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button disabled={pending || !hourOk || !from} onClick={submit}>{pending ? "Saving…" : notify ? "Save and email customers" : "Save without email"}</Button>
        </div>
      }
    >
      <div className="grid gap-4">
        <div className="grid gap-2">
          <Label htmlFor="cut-hour">New cutoff hour (0–23)</Label>
          <Input id="cut-hour" type="number" inputMode="numeric" min={0} max={23} value={hour} onChange={(e) => setHour(e.target.value)} className="w-32" />
          {hourOk && <p className="text-muted-foreground text-xs">Changes close at {cutoffTime(parsed)} the day before each delivery.</p>}
        </div>
        <div className="flex flex-wrap gap-4">
          <div className="grid gap-2">
            <Label htmlFor="cut-from">From</Label>
            <DateInput id="cut-from" min={today} value={from} onChange={(d) => { setFrom(d); if (until < d) setUntil(""); }} className="w-48" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="cut-until">Until (optional)</Label>
            <DateInput id="cut-until" min={from || today} value={until} onChange={setUntil} placeholder="Permanent" clearable className="w-48" />
          </div>
        </div>
        <p className="text-muted-foreground text-xs">These are delivery dates. Leave Until empty for a permanent change.</p>
        <NotifySwitch id="cut-notify" checked={notify} onCheckedChange={setNotify} />
        {hourOk && from && (
          <div className="bg-muted/50 grid gap-1 rounded-md border p-3">
            <p className="text-sm font-medium">{until ? "Temporary change" : "Permanent change"}</p>
            {notify ? (
              <>
                <p className="text-muted-foreground text-xs">
                  {until ? "Email and in-app notice to customers with a delivery on these dates:" : "Email and in-app notice to customers with a plan running or a delivery coming:"}
                </p>
                <p className="text-sm">{cutoffMessage({ hour: parsed, fromDate: from, untilDate: until || null })}</p>
              </>
            ) : (
              <p className="text-muted-foreground text-xs">Nobody is told. The new time still applies.</p>
            )}
          </div>
        )}
        {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
      </div>
    </ResponsiveDialog>
  );
}
