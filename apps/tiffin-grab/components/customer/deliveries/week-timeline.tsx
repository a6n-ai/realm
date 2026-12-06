"use client";
import { ChevronLeft, ChevronRight, Info, Truck } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@foundry/ui/popover";
import { STATUS_COLOR, STATUS_LABEL, type DeliveryStatus } from "@/lib/deliveries/status";
import { cn, FOCUS } from "@/components/kit/cn";
import { TripTimeline } from "@/components/kit/trip-timeline";
import { unitCount } from "@/lib/orders/ordering";
import type { Unit } from "@/lib/deliveries/view";
import { weekColumns, weekDays, weekStartLike, weekTimeline, type Agenda } from "@/lib/deliveries/view/week";
import { useSwipePages } from "@/components/kit/use-swipe-pages";
import { addDaysIso, isoToUtcDate } from "@foundry/commons/util/dates";
import { DATE_LONG, MONTH_DAY_SHORT } from "@/components/kit/date-formats";

const at = (iso: string) => isoToUtcDate(iso);
/** Bare chevron, 44px hit area, no circle or outline. */
export const ARROW = cn(FOCUS, "grid size-11 place-items-center text-[var(--muted-foreground)] transition-colors hover:text-foreground disabled:opacity-30 [touch-action:manipulation]");
const LEGEND: DeliveryStatus[] = ["delivered", "upcoming", "hold", "paused", "holiday"];

interface Props {
  firstWeek: string;
  lastWeek: string;
  week: string;
  today: string;
  selectedDay: string | null;
  agenda: Agenda;
  now: number;
  onPickDay: (iso: string) => void;
  onWeek: (monday: string) => void;
  /** Picker mode (move sheet): days that can't be chosen, and what to do when one is tapped. */
  isDisabled?: (iso: string) => boolean;
  onDisabledTap?: (iso: string) => void;
  /** Days a delivery could run on (move sheet); labelled and drawn as a dashed truck when none is scheduled. */
  deliveryDay?: (iso: string) => boolean;
  unit?: Unit;
}

/** The deliveries week as the subscribe flow's trip timeline: trucks and bars in delivery-status colours, days tappable. */
export function WeekTimeline({ firstWeek, lastWeek, week, today, selectedDay, agenda, onPickDay, onWeek, isDisabled, onDisabledTap, deliveryDay, unit = "tiffin" }: Props) {
  const { trips, dayStatus } = weekTimeline(agenda, week);
  const isos = weekDays(week);
  const cols = weekColumns(week);
  const thisWeek = weekStartLike(today, week);
  const dimBefore = week < thisWeek ? 7 : week > thisWeek ? 0 : isos.indexOf(today);
  const byDay = new Map(trips.map((t) => [t.day, t]));
  const canPrev = week > firstWeek;
  const canNext = week < lastWeek;
  const { ref, bind, go } = useSwipePages({ page: week, canPrev, canNext, step: (dir) => onWeek(addDaysIso(week, 7 * dir)) });

  return (
    <section aria-label="Delivery week" className="c-surface overflow-x-clip rounded-[20px] bg-[var(--card,#fff)] p-4 sm:p-5" data-testid="week-timeline">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-[0.15em] text-[var(--muted-foreground)]">
          {MONTH_DAY_SHORT.format(at(week))} – {MONTH_DAY_SHORT.format(at(addDaysIso(week, 6)))}{week === thisWeek ? " · This week" : ""}
        </p>
        <span className="flex items-center">
          <Legend unit={unit} />
          <button type="button" aria-label="Previous week" disabled={!canPrev} onClick={() => go(-1)} className={ARROW}><ChevronLeft aria-hidden className="size-5" /></button>
          <button type="button" aria-label="Next week" disabled={!canNext} onClick={() => go(1)} className={ARROW}><ChevronRight aria-hidden className="size-5" /></button>
        </span>
      </div>
      <div ref={ref} className="[touch-action:pan-y] motion-reduce:!transform-none" {...bind}>
      <TripTimeline
        weekStart={week}
        trips={trips.map((t) => ({ ...t, color: STATUS_COLOR[t.status] }))}
        dayColor={(d) => (dayStatus[d] ? STATUS_COLOR[dayStatus[d]!] : undefined)}
        pick={{
          selected: selectedDay && weekStartLike(selectedDay, week) === week ? cols[isos.indexOf(selectedDay)]! : null,
          today: week === thisWeek ? cols[isos.indexOf(today)]! : null,
          dimBefore,
          onPick: (d) => onPickDay(isos[cols.indexOf(d)]!),
          disabled: isDisabled && ((d) => isDisabled(isos[cols.indexOf(d)]!)),
          onDisabledTap: onDisabledTap && ((d) => onDisabledTap(isos[cols.indexOf(d)]!)),
          deliveryDay: deliveryDay && ((d) => deliveryDay(isos[cols.indexOf(d)]!)),
          label: (d) => {
            const iso = isos[cols.indexOf(d)]!;
            const s = dayStatus[d];
            const trip = byDay.get(d);
            const holiday = s === "holiday" ? agenda[iso]?.find((x) => x.holiday)?.holiday : null;
            return `${DATE_LONG.format(at(iso))}${s ? `, eating, ${STATUS_LABEL[s]}${holiday ? `: ${holiday}` : ""}` : ", nothing planned"}${trip ? `, delivery arrives with ${unitCount(trip.units, unit)}` : ""}${deliveryDay?.(iso) ? ", delivery day" : ""}`;
          },
        }}
        legend={null}
      />
      </div>
    </section>
  );
}

/** Tap or click: hover-only tooltips never open on phones. */
export function Legend({ unit = "tiffin" }: { unit?: Unit }) {
  return (
    <Popover>
      <PopoverTrigger aria-label="What the colours mean" className={cn(FOCUS, "grid size-11 place-items-center text-[var(--muted-foreground)] transition-colors hover:text-foreground [touch-action:manipulation]")}>
        <Info aria-hidden className="size-4" />
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={6} className="block w-56 c-surface rounded-2xl bg-[var(--card,#fff)] p-3 text-footnote text-foreground shadow-lg transition-none data-starting-style:scale-100 data-starting-style:opacity-100 data-ending-style:scale-100 data-ending-style:opacity-100">
        <p className="flex items-center gap-2 pb-2">
          <Truck aria-hidden className="size-4 shrink-0" />
          Delivery day; the number is how many {unit}s arrive.
        </p>
        <ul className="space-y-1.5 border-t border-border pt-2">
          {LEGEND.map((s) => (
            <li key={s} className="flex items-center gap-2">
              <span aria-hidden className="size-2.5 rounded-full" style={{ background: STATUS_COLOR[s] }} />
              {STATUS_LABEL[s]}
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
