import { cn } from "@foundry/ui/cn";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { type ReactNode, useState } from "react";
import { addDays, formatDay, fromIso, isDeliveryDay, lastDelivery, nextMondayStart, toIso } from "../../lib/plan-builder";
import type { BusinessRules } from "../../lib/rules";

const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...o, timeZone: "UTC" }).format(d);
const monthStart = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
const addMonths = (d: Date, n: number) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));

const RING = "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring";
const ARROW = `flex size-9 items-center justify-center rounded-full border border-border bg-card transition-colors hover:border-brand/40 disabled:cursor-not-allowed disabled:opacity-40 ${RING}`;

/** `[first, last]` after a tap on custom dates: the first day, then the last; a third tap, a day before the first day, or a last day `fits` refuses (too few or too many days) starts again. */
export const nextRange = (start: string | undefined, end: string | undefined, day: string, fits: (end: string) => boolean = () => true): [string, string | undefined] =>
  start && !end && day >= start && fits(day) ? [start, day] : [day, undefined];

function End({ label, date, className }: { label: string; date: Date | null; className?: string }) {
  return (
    <p className={cn("flex flex-col", className)}>
      <span className="type-caption text-muted-foreground">{label}</span>
      <span className="type-label font-semibold whitespace-nowrap">{date ? formatDay(date) : "Not picked"}</span>
    </p>
  );
}

function Quick({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={cn("min-h-11 flex-auto rounded-full border px-3 type-label transition-colors", RING, on ? "border-brand font-semibold text-brand" : "border-border bg-card hover:border-brand/40")}>
      {children}
    </button>
  );
}

/**
 * First and last meal, two quick starts and a month where every delivery day is filled and the first is ringed.
 * `range` is for custom dates: the customer taps both ends, so either may still be missing.
 */
export function StartDate({ value, end, range = false, days, rules, earliest, fits, onPick }: { value?: string; end?: string; range?: boolean; days: number; rules: BusinessRules; earliest: Date; fits?: (start: string, end: string) => boolean; onPick: (start: string, end?: string) => void }) {
  const start = value ? fromIso(value) : null;
  const last = !start ? null : range ? (end ? lastDelivery(start, days, rules) : null) : lastDelivery(start, days, rules);
  const [view, setView] = useState(() => monthStart(start ?? earliest));
  const pick = (d: Date, restart = false) => {
    setView(monthStart(d));
    if (!range) return onPick(toIso(d));
    const [from, to]: [string, string | undefined] = restart ? [toIso(d), undefined] : nextRange(value, end, toIso(d), (to) => fits?.(value!, to) ?? true);
    onPick(from, to);
  };
  const monday = nextMondayStart(earliest, rules);
  // Weeks that are wholly over are left out, so the first month is as short as it can be.
  const thisWeek = addDays(earliest, -((earliest.getUTCDay() + 6) % 7));
  const from = thisWeek > view ? thisWeek : view;
  const blanks = (from.getUTCDay() + 6) % 7;
  const length = Math.round((addMonths(view, 1).getTime() - from.getTime()) / 86_400_000);
  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-border p-3.5 max-sm:gap-3 sm:p-5">
      <div className="flex items-center gap-3">
        <End label="First delivery" date={start} />
        <p className="flex min-w-0 flex-1 items-center gap-2 type-caption font-semibold before:flex-1 before:border-t-2 before:border-dashed before:border-border after:flex-1 after:border-t-2 after:border-dashed after:border-border">
          {days} {days === 1 ? "day" : "days"}
        </p>
        <End label="Last delivery" date={last} className="items-end" />
      </div>
      <div className="flex gap-2">
        <Quick on={value === toIso(earliest)} onClick={() => pick(earliest, true)}>
          As soon as possible
        </Quick>
        {!range && rules.deliveryDays.includes(1) && (
          <Quick on={value === toIso(monday)} onClick={() => pick(monday)}>
            Next Monday
          </Quick>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <p className="type-caption text-muted-foreground">{range ? "Tap your first day, then your last day. Tap again to start over." : "Or tap a date to choose the start day."} Filled dates get a delivery. Faded dates cannot be picked.</p>
        <div className="flex items-center justify-between">
          <button type="button" aria-label="Previous month" disabled={view <= earliest} onClick={() => setView(addMonths(view, -1))} className={ARROW}>
            <ChevronLeft aria-hidden className="size-4" />
          </button>
          <span aria-live="polite" className="type-label font-semibold">
            {fmt(view, { month: "long", year: "numeric" })}
          </span>
          <button type="button" aria-label="Next month" onClick={() => setView(addMonths(view, 1))} className={ARROW}>
            <ChevronRight aria-hidden className="size-4" />
          </button>
        </div>
        <div className="grid grid-cols-7 justify-items-center gap-y-2 max-sm:gap-y-1">
          {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
            <span key={d} aria-hidden className="type-caption text-muted-foreground">
              {d}
            </span>
          ))}
          {Array.from({ length: blanks }, (_, i) => (
            <span key={`blank-${i}`} />
          ))}
          {Array.from({ length }, (_, i) => {
            const d = addDays(from, i);
            const iso = toIso(d);
            const open = d >= earliest && isDeliveryDay(d, rules);
            const first = iso === value;
            const eats = first || Boolean(start && last && d > start && d <= last && isDeliveryDay(d, rules));
            return (
              <button
                key={iso}
                type="button"
                disabled={!open}
                aria-pressed={first || (range && iso === end)}
                aria-label={`${fmt(d, { weekday: "long", day: "numeric", month: "long" })}${eats ? ", delivery day" : ""}`}
                onClick={() => pick(d)}
                className={cn(
                  "flex size-9 items-center justify-center rounded-full type-label tabular-nums transition-colors sm:size-10",
                  RING,
                  eats ? "bg-brand font-semibold text-brand-foreground" : "enabled:border enabled:border-border enabled:hover:bg-muted disabled:text-muted-foreground disabled:opacity-40",
                  first && "font-bold ring-2 ring-brand ring-offset-2 ring-offset-card",
                )}
              >
                {d.getUTCDate()}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
