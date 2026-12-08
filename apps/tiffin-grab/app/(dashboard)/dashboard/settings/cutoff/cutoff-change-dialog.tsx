"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "@foundry/ui/toast";
import { Button } from "@foundry/ui/button";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { ResponsiveDialog } from "@/components/ds";
import { DateInput } from "@/components/dashboard/date-fields";
import { cutoffTime } from "@/lib/deliveries/view/cutoff";
import { createCutoffChangeAction } from "./actions";

export function CutoffChangeDialog({ today }: { today: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [hour, setHour] = useState("");
  const [from, setFrom] = useState("");
  const [until, setUntil] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const parsed = Number(hour);
  const hourOk = hour !== "" && Number.isInteger(parsed) && parsed >= 0 && parsed <= 23;

  const submit = () =>
    start(async () => {
      setError(null);
      const res = await createCutoffChangeAction({ fromDate: from, untilDate: until || undefined, hour: parsed });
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
        if (o) { setHour(""); setFrom(""); setUntil(""); setError(null); }
      }}
      trigger={<Button size="sm">Change cutoff</Button>}
      title="Change cutoff"
      description="Saving emails customers right away. Deliveries already past their cutoff do not change."
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button disabled={pending || !hourOk || !from} onClick={submit}>{pending ? "Saving…" : "Save and email customers"}</Button>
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
        {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
      </div>
    </ResponsiveDialog>
  );
}
