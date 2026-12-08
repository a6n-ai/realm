"use client";

import { Choice, ChoiceGroup, PillToggle, Reason, Stepper } from "@/components/kit";
import { DateField } from "@/components/kit/date-field";
import { DAY_NAME, WEEK_DAYS, type DayOfWeek } from "@/lib/dates/weekdays";
import { formatDateOnly } from "@/lib/format/datetime";
import { mondayFirst, weeklyUnitsOf } from "@/lib/orders/ordering";
import { DeliveryList } from "./delivery-list";
import type { HealthFormProps, HealthFormState } from "./use-health-form";

const Heading = ({ children }: { children: string }) => <h3 className="text-subhead font-semibold">{children}</h3>;

function weekOrder(p: HealthFormProps) {
  const weekStart = WEEK_DAYS.indexOf(p.rules.weekStartDay);
  const position = (d: DayOfWeek) => (WEEK_DAYS.indexOf(d) - weekStart + 7) % 7;
  const names = (days: readonly DayOfWeek[]) => [...days].sort((a, b) => position(a) - position(b)).map((d) => DAY_NAME[d]).join(" and ");
  return { position, names };
}

export function StepSchedule({ f, p }: { f: HealthFormState; p: HealthFormProps }) {
  const { s, options, deliveryWeekdays } = f;
  const { position, names } = weekOrder(p);
  const split = s.unitsPerDelivery ?? [];
  const slots = mondayFirst(deliveryWeekdays).map((day, i) => ({ day, i })).sort((a, b) => position(a.day) - position(b.day));
  const total = weeklyUnitsOf(split);

  return (
    <div className="flex flex-col gap-6">
      {p.catalog.durations?.length ? (
        <section className="flex flex-col gap-2">
          <Heading>How many weeks</Heading>
          <div role="group" aria-label="Weeks" className="flex gap-2">
            {p.catalog.durations.map((d) => (
              <PillToggle key={d.weeks} on={s.durationWeeks === d.weeks} onClick={() => f.set({ durationWeeks: d.weeks })}>{d.weeks}</PillToggle>
            ))}
          </div>
        </section>
      ) : null}

      <section className="flex flex-col gap-2">
        <Heading>Delivery days</Heading>
        {options.length === 1 ? (
          <p className="text-sm">We deliver on {names(deliveryWeekdays)}</p>
        ) : (
          <ChoiceGroup label="Delivery option" value={s.frequencyKey} onChange={(frequencyKey) => f.set({ frequencyKey })} className="flex flex-col gap-3">
            {options.map((o) => (
              <Choice key={o.key} value={o.key} className="w-full p-4">
                <span className="text-headline leading-tight font-semibold">{o.name}</span>
              </Choice>
            ))}
          </ChoiceGroup>
        )}
      </section>

      {slots.length === 2 ? (
        <section role="group" aria-labelledby="health-split" className="flex flex-col gap-3">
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
    </div>
  );
}

export function StepStart({ f, p }: { f: HealthFormState; p: HealthFormProps }) {
  const { s, startWindow: win } = f;
  const { names } = weekOrder(p);
  const runsThrough = p.lastTiffin && p.startBound && win.minDate === p.startBound ? p.lastTiffin : null;

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-2">
        {f.isTrial ? <p className="text-sm">We deliver on {names(win.allowed)}</p> : null}
        <DateField
          id="health-start-date"
          label="First delivery"
          value={s.startDate}
          onChange={(startDate) => f.set({ startDate })}
          today={win.minDate}
          minDate={win.minDate}
          allowedDays={win.allowed}
          closedDates={p.holidayDates}
        />
        {win.allowed.length ? <p className="text-footnote text-muted-foreground">Earliest {formatDateOnly(win.earliest, { mode: "short" })}</p> : null}
        {runsThrough ? <Reason>Your current plan runs to {formatDateOnly(runsThrough, { mode: "short" })}. This one starts after it.</Reason> : null}
      </section>

      <section className="flex flex-col gap-2">
        <Heading>Your deliveries</Heading>
        <DeliveryList planned={f.planned} />
      </section>
    </div>
  );
}
