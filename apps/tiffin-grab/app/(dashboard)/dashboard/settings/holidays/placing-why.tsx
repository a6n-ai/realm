"use client";

import Link from "@/lib/web/link";
import { useRouter } from "@/lib/web/navigation";
import { useState, useTransition } from "react";
import { toast } from "@foundry/ui/toast";
import { Button } from "@foundry/ui/button";
import { ResponsiveDialog } from "@/components/ds";
import { humanDate } from "@/lib/deliveries/view";
import type { NeedsPlacingRow } from "@/lib/deliveries/holidays.service.d1";
import { dismissHolidayDayAction, placeHolidayDayAction } from "./actions";

export function placingSummary(w: NeedsPlacingRow): string {
  if (w.trial) return "Trial order";
  if (w.held) return "Held day";
  if (w.clash.length > 0) return "Another plan in the way";
  if (!w.canGo) return "No free day";
  return "Ready to place";
}

/** The reason as a short link; its dialog lists what staff can do about it, one button per step. */
export function PlacingWhy({ row }: { row: NeedsPlacingRow }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const run = (fn: () => ReturnType<typeof placeHolidayDayAction>) =>
    start(async () => {
      const res = await fn();
      if ("error" in res) return void toast.error(res.error);
      toast.success(res.message ?? "Done");
      setOpen(false);
      router.refresh();
    });

  const days = row.canGo?.map(humanDate).join(", ");
  const clash = row.clash.length > 0;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="text-left text-sm underline-offset-2 hover:underline">{placingSummary(row)}</button>
      <ResponsiveDialog
        open={open}
        onOpenChange={setOpen}
        title={`${row.customerName} · ${row.orderCode}`}
        description={`Closed ${humanDate(row.date)} (${row.holidayName}). ${row.why}`}
        footer={<div className="flex justify-end"><Button variant="outline" onClick={() => setOpen(false)}>Close</Button></div>}
      >
        <ol className="grid gap-2 text-sm">
          {days && (
            <Step n={1} title={clash ? `Place it anyway on ${days}` : `Place it on ${days}`} how={clash ? "These days are on another plan of this customer, so they would get two deliveries." : `The first free plan days from ${humanDate(row.minDate)}. Pick a different day with Place in the row.`}>
              <Button size="sm" variant={clash ? "outline" : undefined} disabled={pending} onClick={() => run(() => placeHolidayDayAction(row.deliveryPublicId, row.minDate))}>{pending ? "Placing…" : clash ? "Place anyway" : "Place"}</Button>
            </Step>
          )}
          <Step n={days ? 2 : 1} title="Open the order" how={clash ? "Change or end the other plan, or move this plan's days, then place." : "See its deliveries, pauses and notes."}>
            <Button size="sm" variant="outline" render={<Link href={`/dashboard/orders/${row.orderPublicId}`} />}>Open order</Button>
          </Step>
          <Step n={days ? 3 : 2} title="Do not make up this day" how="It leaves Needs placing and is noted on the order.">
            <Button size="sm" variant="destructive" disabled={pending} onClick={() => run(() => dismissHolidayDayAction(row.deliveryPublicId))}>Dismiss</Button>
          </Step>
        </ol>
      </ResponsiveDialog>
    </>
  );
}

function Step({ n, title, how, children }: { n: number; title: string; how: string; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2.5 rounded-md border px-3 py-2">
      <span className="text-muted-foreground font-mono text-xs leading-5">{n}</span>
      <span className="grid flex-1 gap-0.5">
        <span>{title}</span>
        <span className="text-muted-foreground text-xs">{how}</span>
      </span>
      {children}
    </li>
  );
}
