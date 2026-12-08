"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { parseIsoDateUtc, weekdayKey } from "@foundry/commons";
import { isoToUtcDate } from "@foundry/commons/util/dates";
import { ChoiceGroup, Reason, SegmentOption, Stepper } from "@/components/kit";
import { cn } from "@/components/kit/cn";
import { DateField } from "@/components/kit/date-field";
import { MONTH_SHORT } from "@/components/kit/date-formats";
import { startDates } from "@/lib/dates/start-date";
import { DAY_NAME, WEEK_DAYS, type DayOfWeek } from "@/lib/dates/weekdays";
import { formatDateOnly } from "@/lib/format/datetime";
import { fitSplit, mondayFirst, unitCount, unitsByWeekday, weeklyUnitsOf } from "@/lib/orders/ordering";
import { DeliveryList } from "./delivery-list";
import { Picked, PRESS, SOFT } from "./look";
import type { HealthFormProps, HealthFormState } from "./use-health-form";

const Heading = ({ children }: { children: string }) => <h3 className="text-subhead font-semibold">{children}</h3>;

function weekOrder(p: HealthFormProps) {
  const weekStart = WEEK_DAYS.indexOf(p.rules.weekStartDay);
  const position = (d: DayOfWeek) => (WEEK_DAYS.indexOf(d) - weekStart + 7) % 7;
  const names = (days: readonly DayOfWeek[]) => [...days].sort((a, b) => position(a) - position(b)).map((d) => DAY_NAME[d]).join(" and ");
  const week = [...WEEK_DAYS].sort((a, b) => position(a) - position(b));
  return { week, position, names };
}

const LETTER: Record<DayOfWeek, string> = { mon: "M", tue: "T", wed: "W", thu: "T", fri: "F", sat: "S", sun: "S" };
const COLUMNS = "grid grid-cols-[2.75rem_repeat(7,minmax(0,1fr))] items-center justify-items-center";

/** One row a week, a dot on each delivery day. A picture: its name says the same in words. */
function WeekCalendar({ weeks, week, days, label }: { weeks: number; week: DayOfWeek[]; days: readonly DayOfWeek[]; label: string }) {
  return (
    <div role="img" aria-label={label} className={cn(SOFT, "rounded-3xl p-3")}>
      <div className={cn(COLUMNS, "pb-1 text-caption-2 font-semibold text-muted-foreground")}>
        <span />
        {week.map((d) => <span key={d}>{LETTER[d]}</span>)}
      </div>
      {Array.from({ length: weeks }, (_, i) => (
        <div key={i} data-week className={cn(COLUMNS, "h-6")}>
          <span className="justify-self-start text-caption-2 text-muted-foreground tabular-nums">wk {i + 1}</span>
          {week.map((d) => (
            <span key={d} data-day={d} data-drop={days.includes(d) || undefined} className={cn("rounded-full", days.includes(d) ? "size-3.5 bg-primary" : "size-1.5 bg-foreground/20")} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function StepSchedule({ f, p }: { f: HealthFormState; p: HealthFormProps }) {
  const { s, options, deliveryWeekdays } = f;
  const { week, position, names } = weekOrder(p);
  const split = s.unitsPerDelivery ?? [];
  const slots = mondayFirst(deliveryWeekdays).map((day, i) => ({ day, i })).sort((a, b) => position(a.day) - position(b.day));
  const total = weeklyUnitsOf(split);
  const weeksLabel = `${s.durationWeeks} ${s.durationWeeks === 1 ? "week" : "weeks"}`;
  const drops = s.durationWeeks * deliveryWeekdays.length;

  /** The card shows the split picking this option would store, so it is the same fit the form applies. */
  const dayCard = (o: (typeof options)[number]) => {
    const days = o.weekdays as DayOfWeek[];
    const byDay = unitsByWeekday(o.key === s.frequencyKey ? split : fitSplit(split.length ? split : [f.mealsPerWeek], days, p.rules), days);
    return (
      <span className="flex w-full flex-col gap-3">
        <span className="flex flex-col">
          <span className="text-title-3 leading-tight font-extrabold tracking-[-0.01em]">{o.name}</span>
          <span className="text-footnote">{week.filter((d) => days.includes(d)).map((d) => `${byDay[d]} on ${DAY_NAME[d]}`).join(", ")}</span>
        </span>
        <span aria-hidden className="grid grid-cols-7 gap-1">
          {week.map((d) => (
            <span key={d} className={cn("grid aspect-square place-items-center rounded-full text-caption-1", days.includes(d) ? "-rotate-6 bg-primary text-subhead font-extrabold text-primary-foreground tabular-nums" : "text-muted-foreground")}>
              {days.includes(d) ? byDay[d] : LETTER[d]}
            </span>
          ))}
        </span>
      </span>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      {p.catalog.durations?.length ? (
        <section className="flex flex-col gap-2">
          <Heading>How many weeks</Heading>
          <div className="drop-shadow-[0_8px_12px_oklch(27%_0.08_352/0.16)]">
            <div className="hg-ticket rounded-3xl bg-(--hg-field) px-3.5 pt-4 pb-3.5 dark:bg-(--primary-wash)">
              <ChoiceGroup label="How many weeks" value={String(s.durationWeeks)} onChange={(weeks) => f.set({ durationWeeks: Number(weeks) })} className="flex flex-wrap justify-center gap-2">
                {p.catalog.durations.map((d) => (
                  <SegmentOption key={d.weeks} value={String(d.weeks)} className={cn(SOFT, PRESS, "grid size-14 flex-none cursor-pointer place-content-center rounded-full text-title-3 leading-none font-extrabold tabular-nums aria-checked:-rotate-8 aria-checked:border-transparent aria-checked:bg-primary aria-checked:text-primary-foreground")}>
                    {d.weeks}
                    <span className="block text-[0.625rem] font-medium">{d.weeks === 1 ? "week" : "weeks"}</span>
                  </SegmentOption>
                ))}
              </ChoiceGroup>
              <p className="mt-3 text-center text-headline font-semibold tabular-nums">{weeksLabel}, {unitCount(f.result?.tiffinCount ?? f.mealsPerWeek * s.durationWeeks, "meal")} in all</p>
            </div>
          </div>
        </section>
      ) : null}

      <section className="flex flex-col gap-2">
        <Heading>Delivery days</Heading>
        {options.length === 1 ? (
          <>
            <p className="text-sm">We deliver on {names(deliveryWeekdays)}</p>
            <div className={cn(SOFT, "rounded-3xl p-4")}>{dayCard(options[0]!)}</div>
          </>
        ) : (
          <ChoiceGroup label="Delivery option" value={s.frequencyKey} onChange={(frequencyKey) => f.set({ frequencyKey })} className="flex flex-col gap-3">
            {options.map((o) => (
              <SegmentOption key={o.key} value={o.key} className={cn(SOFT, PRESS, "group relative w-full cursor-pointer rounded-3xl p-4 text-left aria-checked:bg-(--hg-field) dark:aria-checked:bg-(--primary-wash)")}>
                {dayCard(o)}
                <Picked />
              </SegmentOption>
            ))}
          </ChoiceGroup>
        )}
      </section>

      {slots.length === 2 ? (
        <section role="group" aria-labelledby="health-split" className={cn(SOFT, "flex flex-col gap-3 rounded-3xl p-4")}>
          <h3 id="health-split" className="text-subhead font-semibold">Split each week</h3>
          {slots.map(({ day, i }) => {
            const other = slots.find((x) => x.i !== i)!.i;
            return (
              <div key={day} className="flex items-center justify-between gap-3">
                <span className="text-sm">{DAY_NAME[day]}</span>
                <Stepper label={`${DAY_NAME[day]} meals`} value={split[i] ?? 0} min={1} max={Math.max(1, total - 1)} onChange={(n) => (n > (split[i] ?? 0) ? f.moveMealBetween(other, i) : f.moveMealBetween(i, other))} />
              </div>
            );
          })}
        </section>
      ) : null}

      {deliveryWeekdays.length ? (
        <WeekCalendar weeks={s.durationWeeks} week={week} days={deliveryWeekdays} label={`Deliveries on ${names(deliveryWeekdays)} for ${weeksLabel}, ${drops} ${drops === 1 ? "delivery" : "deliveries"}`} />
      ) : null}
    </div>
  );
}

const PAGES = 7;

/** The first delivery as tear-off calendar pages, one per date the plan can start on. */
function DatePages({ value, dates, onPick }: { value: string; dates: string[]; onPick: (iso: string) => void }) {
  const strip = useRef<HTMLDivElement>(null);
  // Sideways only: scrollIntoView would move the page as well.
  useEffect(() => {
    const box = strip.current;
    const page = box?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (box && page) box.scrollLeft = page.offsetLeft - (box.clientWidth - page.offsetWidth) / 2;
  }, [value]);

  return (
    <div ref={strip} className="relative -mx-4 snap-x scroll-px-4 overflow-x-auto px-4 pt-3 pb-3 [scrollbar-width:none]">
      <ChoiceGroup label="First delivery" value={value} onChange={onPick} className="flex w-max gap-2.5">
        {dates.map((iso) => {
          const day = DAY_NAME[weekdayKey(parseIsoDateUtc(iso))];
          const month = MONTH_SHORT.format(isoToUtcDate(iso));
          const date = Number(iso.slice(8));
          return (
            <SegmentOption key={iso} value={iso} aria-label={`${day}, ${month} ${date}`} className={cn(PRESS, "group relative w-[5.125rem] flex-none cursor-pointer snap-start rounded-2xl text-center aria-checked:-translate-y-0.5 aria-checked:-rotate-4")}>
              <span className={cn(SOFT, "flex flex-col overflow-hidden rounded-2xl pb-2 group-aria-checked:bg-(--hg-field) dark:group-aria-checked:bg-(--primary-wash)")}>
                <span className="bg-primary py-1 text-footnote font-semibold text-primary-foreground">{month}</span>
                <span className="mt-1.5 text-title-1 leading-none font-extrabold tabular-nums">{date}</span>
                <span className="mt-1 text-footnote">{day}</span>
              </span>
              <Picked />
            </SegmentOption>
          );
        })}
      </ChoiceGroup>
    </div>
  );
}

/** `children` are the dishes of the chosen date: none until a released menu covers it. */
export function StepStart({ f, p, children }: { f: HealthFormState; p: HealthFormProps; children?: ReactNode }) {
  const { s, startWindow: win } = f;
  const { names } = weekOrder(p);
  const runsThrough = p.lastTiffin && p.startBound && win.minDate === p.startBound ? p.lastTiffin : null;
  const first = startDates(win.minDate, win.allowed, new Set(p.holidayDates), PAGES);
  // A later pick (More dates, a quote) gets a page of its own, so the choice is always on show.
  const dates = !s.startDate || first.includes(s.startDate) ? first : [...first, s.startDate];
  const setStart = (startDate: string) => f.set({ startDate });

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-1">
        <Heading>First delivery</Heading>
        {f.isTrial ? <p className="text-sm">We deliver on {names(win.allowed)}</p> : null}
        <DatePages value={s.startDate} dates={dates} onPick={setStart} />
        <DateField
          id="health-start-date"
          label="First delivery"
          triggerText="More dates"
          value={s.startDate}
          onChange={setStart}
          today={win.minDate}
          minDate={win.minDate}
          allowedDays={win.allowed}
          closedDates={p.holidayDates}
        />
        {runsThrough ? <Reason>Your current plan runs to {formatDateOnly(runsThrough, { mode: "short" })}. This one starts after it.</Reason> : null}
      </section>

      {children}

      {/* The dish tabs already list the deliveries when the released menu covers them all. */}
      {f.offered.length && f.offered.length === f.planned.length ? null : (
        <section className={cn(SOFT, "flex flex-col gap-2 rounded-3xl p-4")}>
          <Heading>Your deliveries</Heading>
          <DeliveryList planned={f.planned} />
        </section>
      )}
    </div>
  );
}
