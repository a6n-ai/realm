"use client";

import { useRouter } from "@/lib/web/navigation";
import { useState, useTransition } from "react";
import { toast } from "@foundry/ui/toast";
import { CalendarPlusIcon, CircleSlashIcon, SquareArrowOutUpRightIcon } from "lucide-react";
import { Button } from "@foundry/ui/button";
import { ResponsiveDialog, RowActionTooltipButton } from "@/components/ds";
import { humanDate } from "@/lib/deliveries/view";
import { dismissHolidayDayAction, placeHolidayDayAction } from "./actions";
import { DateInput } from "@/components/dashboard/date-fields";

/**
 * Row actions for a closed day still waiting: Place (staff pick the first day; the service takes
 * the first free plan weekdays on or after it), open the order, or Dismiss (written off, logged).
 */
export function PlacingActions({ deliveryPublicId, orderPublicId, label, date: closedDate, canGo, options }: {
  deliveryPublicId: string; orderPublicId: string; label: string; date: string; canGo: string[] | null; options: string[];
}) {
  const router = useRouter();
  const [dialog, setDialog] = useState<"place" | "dismiss" | null>(null);
  const [date, setDate] = useState("");
  const [pending, start] = useTransition();
  const run = (fn: () => ReturnType<typeof placeHolidayDayAction>) =>
    start(async () => {
      const res = await fn();
      if ("error" in res) return void toast.error(res.error);
      toast.success(res.message ?? "Done");
      setDialog(null);
      router.refresh();
    });

  return (
    <div className="flex justify-end gap-1">
      <RowActionTooltipButton icon={CalendarPlusIcon} label="Place" hint="Place: pick the first day it can go" onClick={() => { setDate(canGo?.[0] ?? options[0] ?? ""); setDialog("place"); }} />
      <RowActionTooltipButton icon={SquareArrowOutUpRightIcon} label="Open order" onClick={() => router.push(`/dashboard/orders/${orderPublicId}`)} />
      <RowActionTooltipButton icon={CircleSlashIcon} label="Dismiss" hint="Dismiss: don't place this day" tone="text-destructive" onClick={() => setDialog("dismiss")} />
      <ResponsiveDialog
        open={dialog === "place"}
        onOpenChange={(o) => { if (!o) setDialog(null); }}
        title="Place the closed day"
        contentClassName="whitespace-normal"
        description={`${label} · closed ${humanDate(closedDate)}`}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDialog(null)}>Cancel</Button>
            <Button disabled={pending || !date} onClick={() => run(() => placeHolidayDayAction(deliveryPublicId, date))}>{pending ? "Placing…" : "Place"}</Button>
          </div>
        }
      >
        {options.length > 0 ? (
          <div className="flex flex-col gap-3">
            <p className="text-muted-foreground text-sm text-pretty">
              Pick the first day it goes on; any tiffins left follow on the plan's next free delivery days. Greyed days are not free. It would go on {(canGo ?? options).map(humanDate).join(", ")}.
            </p>
            <DateInput allowed={options} value={date} onChange={setDate} aria-label="Day to place on" className="w-56" />
          </div>
        ) : (
          <p className="text-muted-foreground text-sm text-pretty">This plan has no free delivery day in reach, so there is no day to pick. Dismiss it, or free a day on the plan first.</p>
        )}
      </ResponsiveDialog>
      <ResponsiveDialog
        open={dialog === "dismiss"}
        onOpenChange={(o) => { if (!o) setDialog(null); }}
        title="Dismiss this closed day?"
        contentClassName="whitespace-normal"
        description={`${label} · ${humanDate(closedDate)}. It leaves Needs placing and won't get another day. This is noted on the order.`}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDialog(null)}>Cancel</Button>
            <Button variant="destructive" disabled={pending} onClick={() => run(() => dismissHolidayDayAction(deliveryPublicId))}>{pending ? "Dismissing…" : "Dismiss"}</Button>
          </div>
        }
      >
        {null}
      </ResponsiveDialog>
    </div>
  );
}
