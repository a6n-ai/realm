import { carriesPastSunday } from "@/lib/deliveries/schedule/delivery-dates";
import { WEEK_DAYS } from "@/lib/deliveries/schedule/delivery-days";
import { AnimatePresence, useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { Truck } from "lucide-react";
import type { ReactNode } from "react";
import type { DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { formatDateOnly } from "@/lib/format/datetime";
import { addDaysIso } from "@foundry/commons/util/dates";
import { DAY_SHORT, DAY_NAME } from "@/lib/dates/weekdays";
import { weekColumns } from "@/lib/deliveries/view/week";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const PRIMARY = "var(--primary)";

export type Trip = { day: DayOfWeek; units: number; days: DayOfWeek[]; color?: string };


/** Needs `weekStart`. */
export type TimelinePick = {
  selected: DayOfWeek | null;
  today: DayOfWeek | null;
  /** Days before this are dimmed. */
  dimBefore: number;
  onPick: (day: DayOfWeek) => void;
  label: (day: DayOfWeek) => string;
  /** `onDisabledTap` says why instead of calling `onPick`. */
  disabled?: (day: DayOfWeek) => boolean;
  onDisabledTap?: (day: DayOfWeek) => void;
  /** Drawn as a dashed truck. */
  deliveryDay?: (day: DayOfWeek) => boolean;
};

/** The vertical list is the accessible view; the horizontal rail is decorative, and the only view with `pick`. */
export function TripTimeline({
  trips,
  weekStart,
  dayColor,
  pick,
  legend,
  compact = false,
}: {
  trips: Trip[];
  /** The row list stays for screen readers. */
  compact?: boolean;
  /** First day of the week, a Monday (the drop day for a once-a-week option). */
  weekStart?: string;
  dayColor?: (day: DayOfWeek) => string | undefined;
  pick?: TimelinePick;
  legend?: ReactNode;
}) {
  const reduce = useReducedMotion();
  const spring = reduce ? { duration: 0.15 } : { type: "spring" as const, bounce: 0, duration: 0.4 };
  const tripOf = new Map<DayOfWeek, number>();
  trips.forEach((t, i) => t.days.forEach((d) => tripOf.set(d, i)));
  const tripAt = new Map(trips.map((t) => [t.day, t]));
  const colorOf = (i: number | undefined) => (i == null ? PRIMARY : trips[i]?.color ?? PRIMARY);
  const from = WEEK_DAYS.indexOf(trips.find(carriesPastSunday)?.day ?? "mon");
  const cols = weekStart ? weekColumns(weekStart) : [...WEEK_DAYS.slice(from), ...WEEK_DAYS.slice(0, from)];
  const dateIso = (d: DayOfWeek) => addDaysIso(weekStart ?? "", cols.indexOf(d));
  const dateOf = (d: DayOfWeek) => (weekStart ? formatDateOnly(dateIso(d), { mode: "short" }) : null);

  return (
    <div className="mt-5">
      {!pick && (
      <ol aria-label="Delivery preview" className={compact ? "sr-only" : "relative sm:sr-only"}>
        <AnimatePresence initial={false} mode="popLayout">
          {trips.map((t, i) => (
            <m.li
              key={t.day}
              layout={!reduce}
              initial={{ opacity: 0, y: reduce ? 0 : 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: reduce ? 0 : -8 }}
              transition={spring}
              className="relative grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3 pb-5 last:pb-0"
            >
              {i < trips.length - 1 && (
                <span aria-hidden className="bg-primary/25 absolute top-8 bottom-0 left-[calc(1rem-1px)] w-0.5 rounded-full" />
              )}
              <span aria-hidden className="bg-primary text-primary-foreground relative z-10 grid size-8 place-items-center rounded-full shadow-sm">
                <Truck className="size-4" strokeWidth={2.25} />
              </span>
              <div className="min-w-0 pt-0.5">
                <p className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-body leading-tight font-semibold tracking-[-0.02em]">{DAY_NAME[t.day]}{weekStart ? `, ${dateOf(t.day)}` : ""}</span>
                  <span className="text-primary text-subhead font-semibold tabular-nums">{plural(t.units, "tiffin", "tiffins")}</span>
                </p>
                <p className="text-muted-foreground mt-1 text-footnote">
                  {t.units === 1 && t.days[0] === t.day ? "Eaten the same day" : `For ${t.days.map((d) => DAY_NAME[d]).join(", ").replace(/, ([^,]*)$/, " and $1")}`}
                </p>
              </div>
            </m.li>
          ))}
        </AnimatePresence>
      </ol>
      )}

      <div aria-hidden={pick ? undefined : true} role={pick ? "group" : undefined} aria-label={pick ? "Delivery days" : undefined} className={pick || compact ? "block" : "hidden sm:block"}>
        <div key={pick ? undefined : weekStart ?? "week"} className="grid grid-cols-7">
          {cols.map((d, i) => {
            const trip = tripOf.get(d);
            const eats = trip != null;
            const delivery = tripAt.get(d);
            const joinLeft = eats && i > 0 && tripOf.get(cols[i - 1]!) === trip;
            const joinRight = eats && i < 6 && tripOf.get(cols[i + 1]!) === trip;
            const tint = colorOf(trip);
            const sel = pick?.selected === d;
            const off = pick?.disabled?.(d) ?? false;
            const head = pick ? (
              <>
                <span className={`text-caption-2 font-semibold uppercase tracking-[0.08em] ${eats ? "text-muted-foreground" : "text-muted-foreground/60"}`}>{DAY_SHORT[d]}</span>
                <span className={`grid size-8 place-items-center rounded-full text-callout font-bold tabular-nums ${pick.today === d && !sel ? "border-primary border-2" : ""}`}>{Number(dateIso(d).slice(8))}</span>
              </>
            ) : (
              <>
                <span className={`text-caption-2 font-semibold uppercase tracking-[0.06em] ${eats ? "text-muted-foreground" : "text-muted-foreground/50"}`}>{DAY_SHORT[d]}</span>
                {weekStart && <span className={`text-subhead font-semibold tabular-nums ${eats ? "text-foreground" : "text-muted-foreground/50"}`}>{Number(dateIso(d).slice(8))}</span>}
              </>
            );
            const body = (
              <>
                {head}
                <div className="relative mt-2 flex h-8 w-full items-center justify-center">
                  <span className="bg-border absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2" />
                  {joinLeft && <m.span initial={pick ? false : { scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: reduce ? 0 : 0.25, delay: reduce ? 0 : 0.18 + i * 0.05, ease: [0.22, 1, 0.36, 1] }} className="absolute top-1/2 left-0 h-1 w-1/2 origin-left -translate-y-1/2" style={{ background: tint }} />}
                  {joinRight && <m.span initial={pick ? false : { scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: reduce ? 0 : 0.25, delay: reduce ? 0 : 0.12 + i * 0.05, ease: [0.22, 1, 0.36, 1] }} className="absolute top-1/2 right-0 h-1 w-1/2 origin-left -translate-y-1/2" style={{ background: tint }} />}
                  {delivery ? (
                    <m.span
                      layout={!reduce}
                      initial={pick ? false : reduce ? { opacity: 0 } : { opacity: 0, scale: 0.5 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={reduce ? { duration: 0.15 } : { type: "spring", bounce: 0.25, duration: 0.45, delay: i * 0.05 }}
                      className="c-stop text-primary-foreground relative z-10 grid size-8 place-items-center rounded-full text-footnote font-bold tabular-nums"
                      style={{ background: tint }}
                    >
                      {pick ? <Truck className="size-4" strokeWidth={2.25} /> : delivery.units}
                    </m.span>
                  ) : pick?.deliveryDay?.(d) ? (
                    <span className="bg-card text-muted-foreground relative z-10 grid size-6 place-items-center rounded-full border-[1.5px] border-dashed">
                      <Truck className="size-3" strokeWidth={2.25} />
                    </span>
                  ) : eats ? (
                    <span className="bg-card relative z-10 size-3.5 rounded-full border-[3px]" style={{ borderColor: dayColor?.(d) ?? tint }} />
                  ) : (
                    <span className="bg-border relative z-10 size-2 rounded-full" />
                  )}
                </div>
                {pick ? (
                  <span className="mt-2 h-5 text-footnote font-semibold tabular-nums" style={{ color: tint }}>
                    {delivery ? delivery.units : ""}
                  </span>
                ) : null}
              </>
            );
            return pick ? (
              <button
                key={d}
                type="button"
                aria-pressed={sel}
                aria-disabled={off || undefined}
                aria-label={`${pick.label(d)}${off ? ", unavailable" : ""}`}
                onClick={() => (off ? pick.onDisabledTap?.(d) : pick.onPick(d))}
                className={`flex min-w-0 flex-col items-center rounded-[14px] pt-1.5 [touch-action:manipulation] ${sel ? "ring-primary bg-primary/10 ring-[1.5px] ring-inset" : ""} ${off && !sel ? "opacity-35" : i < pick.dimBefore && !sel ? "opacity-50" : ""}`}
              >
                {body}
              </button>
            ) : (
              <div key={d} className="flex flex-col items-center">{body}</div>
            );
          })}
        </div>
        {legend !== undefined ? legend : (
        <p className="text-muted-foreground mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-caption">
          <span className="inline-flex items-center gap-1.5">
            <span className="c-stop bg-primary text-primary-foreground grid size-4 place-items-center rounded-full text-caption-2 font-bold">{pick ? <Truck className="size-2.5" /> : 2}</span>
            {pick ? "Delivery day" : "Delivery, tiffins it brings"}
          </span>
          {pick || WEEK_DAYS.some((d) => tripOf.has(d) && !tripAt.has(d)) ? (
            <span className="inline-flex items-center gap-1.5">
              <span className="border-primary size-3 rounded-full border-[3px]" />
              From an earlier delivery
            </span>
          ) : null}
        </p>
        )}
      </div>
    </div>
  );
}
