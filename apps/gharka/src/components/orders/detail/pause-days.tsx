import { Button } from "@foundry/ui/admin/button";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { ResponsiveDialog } from "@foundry/ui/admin/responsive-dialog";
import { toast } from "@foundry/ui/admin/toast";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { errorText } from "../../../lib/error-copy";
import { changeDaysFn } from "../../../lib/orders/orders.fns";
import { dayCalls } from "../../../lib/subscribe/day-calls";
import { shortDate } from "../format";
import type { OrderData } from "./parts";

/** The kitchen's pause limits and how much of them this order has used. Staff pauses are not held to them. */
function limitsText({ order }: OrderData) {
  const { maxPauses, maxPauseDays, maxPauseStretch } = order.pauseLimits;
  const held = order.deliveries.filter((d) => d.status === "paused" && !d.holidayId).length;
  const parts = [`${held} ${held === 1 ? "day" : "days"} paused so far`];
  if (maxPauseDays !== null) parts.push(`limit ${maxPauseDays} days`);
  if (maxPauses !== null) parts.push(`${maxPauses} separate pauses`);
  if (maxPauseStretch !== null) parts.push(`${maxPauseStretch} days in a row`);
  return parts.join(" · ");
}

/** Pause or resume several days at once. Ticked scheduled days are paused, ticked paused days resumed. */
export function PauseDays({ data }: { data: OrderData }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const days = data.order.deliveries.filter((d) => data.now < d.cutoffAt && !d.holidayId && (d.status === "scheduled" || d.status === "paused"));
  if (!data.canUpdate || data.order.status !== "active" || !days.length) return null;

  async function save() {
    setBusy(true);
    const chosen = days.filter((d) => picked.includes(d.date));
    let changed = 0;
    try {
      let code: string | undefined;
      const of = (status: string) => chosen.filter((d) => d.status === status).map((d) => d.date);
      for (const call of dayCalls(of("scheduled"), of("paused"))) {
        const res = await changeDaysFn({ data: { orderId: data.order.id, ...call } });
        changed += "done" in res ? (res.done ?? 0) : 0;
        if (!res.ok) {
          code = res.code;
          break;
        }
      }
      if (code) toast.error(`${errorText(new Error(code))} ${changed} of ${chosen.length} days were changed.`);
      else toast.success(`${changed} ${changed === 1 ? "day" : "days"} changed`);
      setOpen(false);
      await router.invalidate();
    } catch (err) {
      toast.error(errorText(err));
      // Earlier calls may have gone through.
      await router.invalidate();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setPicked([]);
          setOpen(true);
        }}
      >
        Pause days
      </Button>
      <ResponsiveDialog open={open} onOpenChange={setOpen} title="Pause or resume days" description="Each paused day is added back after the last delivery.">
        <div className="grid gap-3">
          <p className="text-xs text-muted-foreground">{limitsText(data)}</p>
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setPicked(days.filter((d) => d.status === "scheduled").map((d) => d.date))}>
              Pause all
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setPicked(days.filter((d) => d.status === "paused").map((d) => d.date))}>
              Resume all
            </Button>
          </div>
          <div className="grid max-h-72 gap-2 overflow-y-auto">
            {days.map((d) => (
              <Checkbox key={d.id} checked={picked.includes(d.date)} onChange={(on) => setPicked(on ? [...picked, d.date] : picked.filter((x) => x !== d.date))}>
                {`${shortDate(d.date)} · ${d.status === "paused" ? "resume" : "pause"}`}
              </Checkbox>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={busy || !picked.length} onClick={() => void save()}>
              Save
            </Button>
          </div>
        </div>
      </ResponsiveDialog>
    </>
  );
}
