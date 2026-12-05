import { useEffect, useState } from "react";
import { Info } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@foundry/ui/tooltip";
import type { ClientCatalogSnapshot } from "@/lib/catalog/types";
import { mealAllowedDays, scheduleError, selectableFrequencies, servesWeekends, tiffinBounds, type WizardSelections } from "@/lib/wizard/selections";
import { CurrentPlanHint, type CurrentPlanSummary } from "../current-plan-hint";
import { ofCategory, savePct } from "@/lib/pricing/discounts";
import { OptionCard, Pill, PillToggle } from "@/components/kit";
import { dayAllowed, onlyOnMessage, planWeek, type DayOfWeek, WEEK_DAYS } from "@/lib/deliveries/schedule/delivery-days";
import { TripTimeline } from "../../kit/trip-timeline";
import { isWeekendDay } from "@foundry/commons/util/dates";
import { DAY_SHORT } from "@/lib/dates/weekdays";

const H = "text-muted-foreground text-footnote font-semibold tracking-[0.02em]";

export function StepSchedule({
  catalog,
  selections,
  set,
  currentPlan = null,
  preview = true,
}: {
  /** The weekday preview card; off when the dated one under the plan length shows on the same page. */
  preview?: boolean;
  catalog: ClientCatalogSnapshot;
  selections: WizardSelections;
  set: (patch: Partial<WizardSelections>) => void;
  currentPlan?: CurrentPlanSummary | null;
}) {
  // Only frequencies that deliver on the meal size's allowed days (all of them when it has none).
  const catalogFrequencies = selectableFrequencies(catalog, selections);
  const allowed = mealAllowedDays(catalog, selections);
  // Display order only: the default selection below still follows catalog order.
  const frequencies = catalogFrequencies.toSorted((a, b) => (a.weekdays?.length ?? 0) - (b.weekdays?.length ?? 0));
  // The suggestion lives on the card it's about (the old top banner duplicated it): biggest saving reads "Best value".
  const bestSave = Math.max(0, ...frequencies.map((f) => savePct(ofCategory(catalog.discounts, f.foodCategory), "delivery", f.publicId, selections.durationWeeks ?? 0, catalog.maxDiscountPct, selections.eatingDays?.length ?? 7)));
  const bounds = tiffinBounds(catalog);
  const row = frequencies.find((f) => f.key === selections.frequencyKey);
  const deliveryDays = (row?.weekdays ?? []) as DayOfWeek[];
  const eating = selections.eatingDays ?? [];

  const setEating = (days: DayOfWeek[]) => {
    const sorted = WEEK_DAYS.filter((d) => days.includes(d));
    set({ eatingDays: sorted, includeSaturday: sorted.includes("sat"), includeSunday: sorted.includes("sun") });
  };

  // Initial selections are static, so pick the first real frequency once the catalog is known. Eating days start
  // as Mon–Fri (clipped to the max) and are independent of the delivery type.
  useEffect(() => {
    if (row || !catalogFrequencies[0]) return;
    set({ frequencyKey: catalogFrequencies[0].key });
    if (eating.length > bounds.max) setEating(eating.slice(0, bounds.max));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row, frequencies.length]);

  const weekendsOff = !servesWeekends(catalog, selections);
  const open = (d: DayOfWeek) => !(weekendsOff && isWeekendDay(d)) && dayAllowed(d, allowed);
  // The range a customer can actually pick: "3 to 7" is wrong when the weekend or the meal size closes days.
  const max = Math.min(bounds.max, WEEK_DAYS.filter(open).length);
  const min = Math.min(bounds.min, max);

  // A tap the limit refuses says why on the hint line, instead of a greyed pill that looks broken.
  const [nudge, setNudge] = useState<"max" | "min" | null>(null);
  const toggle = (day: DayOfWeek) => {
    if (eating.includes(day)) {
      if (eating.length > min) { setEating(eating.filter((d) => d !== day)); setNudge(null); }
      else setNudge("min");
    } else if (eating.length < max) { setEating([...eating, day]); setNudge(null); }
    else setNudge("max");
  };

  const trips = row ? planWeek(deliveryDays, eating) : null;
  const error = row && eating.length >= min ? scheduleError(catalog, selections) : null;
  const atMax = eating.length >= max;
  const atMin = eating.length <= min;
  const closedNote = allowed?.length ? `${onlyOnMessage(allowed)}.` : weekendsOff ? "No weekend dish with this meal." : null;

  return (
    <div className="space-y-8">
      {currentPlan ? (
        <CurrentPlanHint>Your current plan: {currentPlan.daysPerWeek} days a week.</CurrentPlanHint>
      ) : null}

      <section aria-labelledby="sched-eating">
        <h2 id="sched-eating" className={H}>Tap the days you eat.</h2>
        <div className="mt-3 flex gap-1.5 sm:gap-2">
          {WEEK_DAYS.map((day) => {
            const on = eating.includes(day);
            return (
              // Only a day the meal can't come on is disabled; the pick limit answers on the hint line.
              <PillToggle key={day} on={on} disabled={!on && !open(day)} onClick={() => toggle(day)}>
                {DAY_SHORT[day]}
              </PillToggle>
            );
          })}
        </div>
        <p className="mt-4 flex items-baseline justify-between gap-3" aria-live="polite">
          <span className="leading-none">
            <span className="text-primary text-title-1 font-bold tracking-[-0.03em] tabular-nums">{eating.length}</span>
            <span className="text-muted-foreground ml-1 text-sm font-medium">{eating.length === 1 ? "tiffin" : "tiffins"} a week</span>
          </span>
          <span className={`text-footnote text-right ${eating.length < min ? "text-destructive font-medium" : nudge ? "text-foreground font-medium" : "text-muted-foreground"}`}>
            {nudge === "max" && atMax ? `Up to ${max} days. Tap a picked day to free one.` : nudge === "min" && atMin ? `Keep at least ${min} days.` : min === max ? `Pick ${min} days` : `Pick ${min} to ${max} days`}
          </span>
        </p>
        {closedNote ? <p className="text-muted-foreground mt-2 text-footnote text-pretty">{closedNote}</p> : null}
        {error ? <p role="alert" className="text-destructive mt-2 text-sm text-pretty">{error}</p> : null}
      </section>

      <section aria-labelledby="sched-delivery">
        <h2 id="sched-delivery" className={`${H} flex items-center gap-1.5`}>
          Deliveries a week
          <Tooltip delay={0}>
            <TooltipTrigger type="button" className="text-muted-foreground hover:text-foreground">
              <Info className="size-[15px]" />
              <span className="sr-only">About delivery days</span>
            </TooltipTrigger>
            <TooltipContent>Fewer deliveries means some tiffins come a day or two before you eat them; the preview below shows which. Delivery days stay fixed until your plan ends.</TooltipContent>
          </Tooltip>
        </h2>
        {frequencies.length === 0 ? <p role="alert" className="text-destructive mt-3 text-sm text-pretty">No delivery plan fits this meal&apos;s days.</p> : null}
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {frequencies.map((f) => {
            const active = f.key === selections.frequencyKey;
            const n = eating.length;
            const save = savePct(ofCategory(catalog.discounts, f.foodCategory), "delivery", f.publicId, selections.durationWeeks ?? 0, catalog.maxDiscountPct, n);
            const next = n < max ? savePct(ofCategory(catalog.discounts, f.foodCategory), "delivery", f.publicId, selections.durationWeeks ?? 0, catalog.maxDiscountPct, n + 1) : save;
            return (
              <OptionCard
                key={f.key}
                selected={active}
                // Delivery type only: eating days are chosen first, so switching never changes how many tiffins they get.
                onClick={() => set({ frequencyKey: f.key })}
                className="flex min-h-24 flex-col items-start justify-between gap-3 p-4"
              >
                <span className="flex w-full items-start justify-between gap-2">
                  <span className="leading-none">
                    <span className="text-title-1 font-bold tracking-[-0.03em]">{f.weekdays?.length}</span>
                    <span className="text-muted-foreground ml-1.5 text-subhead font-medium">deliveries a week</span>
                  </span>
                  <span className="sr-only">{f.name}</span>
                  {/* Green like the bundle step's price marks: savings read as money, the saffron stays for selection. */}
                  {save > 0 && <Pill tone="ok" size="sm" aria-label={`Save ${save}%`}>{save === bestSave ? `Best value · Save ${save}%` : `Save ${save}%`}</Pill>}
                </span>
                <span className={`text-subhead font-medium ${active ? "text-foreground" : "text-muted-foreground"}`}>
                  {(f.weekdays as DayOfWeek[]).map((d) => DAY_SHORT[d]).join(" · ")}
                </span>
                {next > save && <span className="text-muted-foreground text-footnote">Eat {n + 1} days: save {next}%</span>}
              </OptionCard>
            );
          })}
        </div>
      </section>

      {preview ? (
        <section aria-labelledby="sched-preview" className="c-glass-card rounded-[20px] p-5">
          {/* The tiffin count already sits under the day pills; this card only shows how they arrive. */}
          <h2 id="sched-preview" className={H}>How your tiffins arrive</h2>
          {trips ? <TripTimeline trips={trips} compact /> : null}
        </section>
      ) : null}
    </div>
  );
}
