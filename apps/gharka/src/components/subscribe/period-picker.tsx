import { cn } from "@foundry/ui/cn";
import { ToggleGroup, ToggleGroupItem } from "@foundry/ui/toggle-group";
import { Minus, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { pctText } from "../../lib/discounts/pricing";
import { daySetLabel, defaultPick, deliveryDayCount, lengthLabel, MAX_PLAN_DAYS, type OrderPeriod, type PeriodPick, setKey } from "../../lib/order-periods/period";
import { formatAed } from "../../lib/plan-builder";
import { WEEKDAY_CODES } from "../../lib/rules";

const WEEK = [...WEEKDAY_CODES.slice(1), WEEKDAY_CODES[0]];
const name = (code: string) => code[0].toUpperCase() + code.slice(1);

/** Another period keeps the day set if it offers it, else takes its first; the count starts again at 1. */
export const switchPeriod = (periods: readonly OrderPeriod[], value: PeriodPick, id: string): PeriodPick =>
  defaultPick(periods, { period: id, set: value.set }) ?? value;

const countQuestion = (p: OrderPeriod) => {
  if (p.days === 1) return `How many ${p.unit}?`;
  return p.unit === "weeks" && p.days === 4 ? "How many months?" : "How many?";
};

export function Section({ title, aside, tight, children }: { title: string; aside?: string; /** Closer spacing on a phone, where the step has to fit one screen. */ tight?: boolean; children: ReactNode }) {
  return (
    <fieldset className={cn("flex min-w-0 flex-col gap-4", tight && "max-sm:gap-2")}>
      <legend className={cn("mb-4 flex flex-wrap items-center gap-x-3 gap-y-1", tight && "max-sm:mb-2")}>
        <span className="type-title font-semibold">{title}</span>
        {aside && <span className="type-body-s text-muted-foreground">{aside}</span>}
      </legend>
      {children}
    </fieldset>
  );
}

const STEP = "flex size-11 items-center justify-center rounded-full border border-border bg-card transition-colors hover:border-brand/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-45";

/** Length, count and weekdays. No data of its own, so Settings can show it as a preview. */
export function PeriodPicker({ periods, value, onChange, pricePerDay, savePct }: { periods: readonly OrderPeriod[]; value: PeriodPick; onChange: (pick: PeriodPick) => void; pricePerDay?: (p: OrderPeriod) => number | null; savePct?: (p: OrderPeriod) => number | undefined }) {
  const period = periods.find((p) => p.id === value.period);
  if (!period) return null;
  const codes = period.daySets.find((s) => setKey(s) === value.set) ?? period.daySets[0] ?? [];
  const more = value.count < period.maxCount && deliveryDayCount(period, codes, value.count + 1) <= MAX_PLAN_DAYS;
  return (
    <div className="flex min-w-0 flex-col gap-6 max-sm:gap-4">
      <Section title="How long is the plan?" tight>
        <div role="radiogroup" aria-label="Plan length" className={cn("grid gap-2 sm:gap-3", periods.length === 4 ? "grid-cols-2" : "grid-cols-3")}>
          {periods.map((p) => {
            const on = p.id === value.period;
            const price = pricePerDay?.(p);
            const saved = savePct?.(p);
            const soft = on ? "text-brand-foreground/80" : "text-muted-foreground";
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => onChange(switchPeriod(periods, value, p.id))}
                className={cn(
                  "flex min-w-0 flex-col items-center gap-0.5 rounded-2xl border px-1.5 py-3 text-center max-sm:gap-0 max-sm:py-2 break-words transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                  on ? "border-brand bg-brand text-brand-foreground" : "border-border bg-card hover:border-brand/40",
                )}
              >
                <span className="type-label font-semibold">{p.label}</span>
                <span className={cn("type-caption", soft)}>{p.unit === "custom" ? "Your own dates" : lengthLabel(p)}</span>
                {pricePerDay && <span className={cn("type-caption tabular-nums", soft)}>{price == null ? " " : `${formatAed(price)}/day`}</span>}
                {saved ? <span className={cn("type-caption font-semibold tabular-nums", !on && "text-brand")}>Save {pctText(saved)}</span> : null}
              </button>
            );
          })}
        </div>
        {period.maxCount > 1 && (
          <div className="flex items-center justify-between gap-3">
            <span className="type-body">{countQuestion(period)}</span>
            <div className="flex items-center gap-3">
              <button type="button" aria-label="One fewer" disabled={value.count <= 1} onClick={() => onChange({ ...value, count: value.count - 1 })} className={STEP}>
                <Minus aria-hidden className="size-4" />
              </button>
              <output className="min-w-6 text-center type-title font-semibold tabular-nums">{value.count}</output>
              <button type="button" aria-label="One more" disabled={!more} onClick={() => onChange({ ...value, count: value.count + 1 })} className={STEP}>
                <Plus aria-hidden className="size-4" />
              </button>
            </div>
          </div>
        )}
      </Section>

      {period.daySets.length > 1 && (
        <Section title="Which days should we deliver?" tight>
          {/* A single toggle group reports "" when the pressed item is pressed again: that keeps the set. */}
          <ToggleGroup type="single" aria-label="Delivery days" value={value.set} onValueChange={(set) => set && onChange({ ...value, set })} className="w-full rounded-full bg-muted p-1">
            {period.daySets.map((s) => (
              <ToggleGroupItem key={setKey(s)} value={setKey(s)} className="h-10 flex-1 rounded-full! type-label data-pressed:bg-card data-pressed:font-semibold data-pressed:shadow-sm">
                {daySetLabel(s)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <div role="img" aria-label={`Delivered ${daySetLabel(codes)}`} className="flex justify-between gap-1 max-sm:hidden">
            {WEEK.map((d) => (
              <span key={d} aria-hidden className={cn("flex aspect-square w-full max-w-10 items-center justify-center rounded-full type-caption", codes.includes(d) ? "bg-brand font-semibold text-brand-foreground" : "bg-muted text-muted-foreground")}>
                {name(d)}
              </span>
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}
