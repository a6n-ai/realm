"use client";

import { useRouter } from "@/lib/web/navigation";
import { useState, useTransition } from "react";
import { Button } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { ResponsiveDialog } from "@/components/ds";
import { unwrapAction } from "@/lib/actions/unwrap";
import { NO_WEEKEND_DISH, allowedDaysError, dayAllowed, eatingDaysError, onlyOnMessage, planWeek, type DayOfWeek, WEEK_DAYS } from "@/lib/deliveries/schedule/delivery-days";
import { changeEatingDaysAction } from "./actions";
import { isWeekendDay } from "@foundry/commons/util/dates";
import { HoverHint } from "@/components/ds/hover-hint";

const cap = (d: string) => d.charAt(0).toUpperCase() + d.slice(1);

/** Admin: change the days a customer eats. Delivery days and the tiffin balance stay; the server reschedules what's still open. */
export function EatingDaysControl({
  orderId,
  eatingDays,
  deliveryDays,
  servesWeekends,
  mealDays = null,
  bounds,
  toFiveDay = false,
}: {
  orderId: string;
  eatingDays: DayOfWeek[];
  /** The frequency's delivery days: every eating day rides the nearest one at or before it. */
  deliveryDays: DayOfWeek[];
  servesWeekends: boolean;
  /** The meal size's allowed days; others can't be picked. (Not `allowedDays`: on this page that means start/delivery days.) */
  mealDays?: DayOfWeek[] | null;
  bounds: { min: number; max: number };
  /** A WordPress plan still on MWF: saving moves it to 5-day delivery, even with the same days. */
  toFiveDay?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(eatingDays);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const invalid = eatingDaysError(deliveryDays, value, bounds) ?? allowedDaysError(value, mealDays);
  const combined = (planWeek(deliveryDays, value) ?? []).filter((t) => t.units > 1);
  const unchanged = value.join() === eatingDays.join() && !toFiveDay;

  const save = () =>
    start(async () => {
      setError(null);
      try {
        await unwrapAction(changeEatingDaysAction(orderId, value));
        setOpen(false);
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't change the eating days");
      }
    });

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) { setValue(eatingDays); setError(null); }
      }}
      trigger={<Button size="sm" variant="ghost" className="-my-1 h-7 px-2">Edit</Button>}
      title="Change eating days"
      description={toFiveDay
        ? "This WordPress plan is on Mon, Wed, Fri delivery. Saving moves it to 5 days a week. The number of tiffins stays the same; upcoming deliveries are rescheduled onto the days below."
        : "Delivery days and the number of tiffins stay the same. Upcoming deliveries are rescheduled onto the new days, so the last delivery date moves."}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button disabled={pending || unchanged || invalid != null} onClick={save}>{pending ? "Saving…" : "Save"}</Button>
        </div>
      }
    >
      <div className="grid gap-2">
        <div className="flex flex-wrap gap-1.5">
          {WEEK_DAYS.map((d) => {
            const on = value.includes(d);
            const noDish = !servesWeekends && (isWeekendDay(d));
            const offDay = !on && !dayAllowed(d, mealDays);
            const disabled = noDish || offDay;
            const hint = noDish ? NO_WEEKEND_DISH : offDay && mealDays ? onlyOnMessage(mealDays) : undefined;
            const dayButton = (
              <button
                type="button"
                aria-pressed={on}
                disabled={disabled}
                onClick={() => setValue(WEEK_DAYS.filter((x) => (x === d ? !on : value.includes(x))))}
                className={cn(
                  "rounded-md border px-3 py-1.5 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-40",
                  on ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted",
                )}
              >
                {cap(d)}
              </button>
            );
            return (
              <HoverHint key={d} text={hint}>
                {disabled && hint ? (
                  <span tabIndex={0} className="inline-flex rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                    {dayButton}
                  </span>
                ) : (
                  dayButton
                )}
              </HoverHint>
            );
          })}
        </div>
        <p className="text-muted-foreground text-xs">Delivered on {deliveryDays.map(cap).join(", ")}.</p>
        {!servesWeekends && <p className="text-muted-foreground text-xs text-pretty">{NO_WEEKEND_DISH}.</p>}
        {combined.length > 0 && (
          <p className="text-muted-foreground text-xs">
            {combined.map((t) => `${cap(t.day)} brings ${t.days.map(cap).join(" + ")}`).join(" · ")}
          </p>
        )}
        {(invalid && !unchanged) || error ? <p role="alert" className="text-destructive text-sm">{error ?? invalid}</p> : null}
      </div>
    </ResponsiveDialog>
  );
}
