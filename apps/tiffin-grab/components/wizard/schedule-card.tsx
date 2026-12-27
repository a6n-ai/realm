"use client";
import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { PlanType } from "@/db/schema/enums";
import { parseIsoDateUtc, weekdayKey } from "@foundry/commons";
import { formatDateOnly, formatMenuWeekRange } from "@/lib/format/datetime";
import { placeHolidays, previewWeeks, subscriptionTrips, type DatedTrip } from "@/lib/deliveries/schedule/delivery-dates";
import { orderDeliveryDays, type DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { trialDeliveryDates } from "@/lib/trial/schedule";
import { TripTimeline } from "../kit/trip-timeline";
import { useSwipePages } from "@/components/kit/use-swipe-pages";

/** From the same date walks the server runs; null while incomplete or invalid. */
export function plannedSchedule(
  input:
    | { kind: "trial"; startDate: string; picks: readonly string[] }
    | { kind: "weekly"; startDate: string; durationWeeks: number; frequency?: { key: string; weekdays: readonly string[] | null; template?: PlanType } | null; eatingDays: readonly string[] },
): { trips: DatedTrip[]; shifted: boolean; planType: PlanType } | null {
  if (!input.startDate) return null;
  try {
    if (input.kind === "trial") {
      if (!input.picks.length) return null;
      const dates = trialDeliveryDates(input.startDate, input.picks.length, input.picks);
      return {
        trips: dates.map((d) => {
          const day = weekdayKey(parseIsoDateUtc(d)) as DayOfWeek;
          return { dateIso: d, day, units: 1, days: [day] };
        }),
        shifted: false,
        planType: "tiffin",
      };
    }
    if (!input.frequency || !input.eatingDays.length) return null;
    const deliveryDays = orderDeliveryDays({ frequencyKey: input.frequency.key, weekdays: input.frequency.weekdays as DayOfWeek[] | null, includeSaturday: false, includeSunday: false });
    const planType: PlanType = input.frequency.template ?? "tiffin";
    const r = subscriptionTrips({ startDate: input.startDate, durationWeeks: input.durationWeeks, deliveryDays, eatingDays: input.eatingDays as DayOfWeek[], planType });
    return r && { ...r, planType };
  } catch {
    return null;
  }
}

const H = "text-muted-foreground text-footnote font-semibold tracking-[0.02em]";

export function ScheduleCard({ trips: planned, shifted, planType, holidays }: { trips: DatedTrip[]; shifted: boolean; planType: PlanType; holidays?: Record<string, string> }) {
  const { trips, closures } = useMemo(() => placeHolidays(planned, holidays), [planned, holidays]);
  const weeks = previewWeeks(trips, planType);
  const [page, setPage] = useState(0);
  // A new start or duration reshapes the weeks.
  const shape = `${trips[0]!.dateIso}:${trips.length}`;
  const [seen, setSeen] = useState(shape);
  if (seen !== shape) {
    setSeen(shape);
    setPage(0);
  }
  const i = Math.min(page, weeks.length - 1);
  const w = weeks[i]!;
  const last = i === weeks.length - 1;
  const { ref, bind, go } = useSwipePages({ page: w.weekStart, canPrev: i > 0, canNext: !last, step: (dir) => setPage(i + dir) });
  const navBtn = "grid size-11 place-items-center text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40 disabled:hover:text-muted-foreground";
  return (
    <section aria-labelledby="start-preview" className="c-glass-card rounded-[20px] p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="start-preview" className={H}>How your tiffins arrive</h2>
          <p className="mt-0.5 text-sm font-semibold" aria-live="polite">
            {weeks.length > 1 ? <>Week {i + 1} of {weeks.length}<span className="text-muted-foreground font-normal">, </span></> : null}
            <span className={weeks.length > 1 ? "text-muted-foreground font-normal" : ""}>{formatMenuWeekRange(w.weekStart)}</span>
          </p>
        </div>
        {weeks.length > 1 && (
          <div className="-my-2 -mr-3 flex shrink-0">
            <button type="button" className={navBtn} disabled={i === 0} onClick={() => go(-1)} aria-label="Previous week">
              <ChevronLeft className="size-5" />
            </button>
            <button type="button" className={navBtn} disabled={last} onClick={() => go(1)} aria-label="Next week">
              <ChevronRight className="size-5" />
            </button>
          </div>
        )}
      </div>
      {closures.length > 0 && (
        <ul aria-label="Holidays in your plan" className="mt-4 grid gap-2">
          {closures.map((c) => (
            <li key={c.dateIso} className="rounded-2xl bg-warn/15 px-3 py-2 text-xs text-pretty">
              <strong>{c.name}, {formatDateOnly(c.dateIso, { mode: "short" })}.</strong>{" "}
              We are closed, so there is no delivery that day.{" "}
              {c.movedTo ? "You still get every tiffin." : "We will place this tiffin on a new day."}
            </li>
          ))}
        </ul>
      )}
      <div ref={ref} {...bind} className="[touch-action:pan-y] motion-reduce:!transform-none">
        <TripTimeline trips={w.trips} weekStart={w.weekStart} compact />
      </div>
      {last && shifted && weeks.length > 1 && (
        <p className="text-muted-foreground mt-3 text-xs text-pretty">
          Days in your first week before your start date are added here, so you still get every tiffin.
        </p>
      )}
    </section>
  );
}

