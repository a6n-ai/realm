"use client";

import { useFormatMoney } from "@/components/app-currency";
import { Choice, ChoiceGroup, Notice, Pill, PillToggle, SegmentOption, Stepper } from "@/components/kit";
import { selectablePlans } from "@/components/wizard/plan-filter";
import { listableMealSizes } from "@/lib/catalog/types";
import { quickMealPicks, sizeChoice } from "@/lib/health-form/meal-form";
import { effectivePrice } from "@/lib/pricing";
import type { HealthFormProps, HealthFormState } from "./use-health-form";

const Heading = ({ children }: { children: string }) => <h3 className="text-subhead font-semibold">{children}</h3>;

export function StepMeals({ f, p }: { f: HealthFormState; p: HealthFormProps }) {
  const { catalog, rules, trial } = p;
  const { s } = f;
  const money = useFormatMoney();
  const plans = selectablePlans(catalog);
  const sizes = listableMealSizes(catalog.mealSizes, s.mealSizeId).filter((m) => m.planKey === s.planKey);
  const { regular, trial: trialSize } = sizeChoice(catalog, s.planKey);
  // A quoted or renewed cart can hold a custom size: the one-size line would then name a size that is not ordered.
  const only = regular.length === 1 && ["", regular[0]!.publicId, trialSize?.publicId].includes(s.mealSizeId) ? regular[0]! : null;
  const shown = only && f.isTrial && trialSize ? trialSize : only;
  const picks = quickMealPicks(rules.limits);
  const { min, max } = rules.limits;
  const kcal = (m: (typeof sizes)[number]) => (m.kcalMax > 0 ? <span className="text-footnote text-muted-foreground tabular-nums">{m.kcalMin} to {m.kcalMax} kcal</span> : null);
  const price = (m: (typeof sizes)[number]) => <span className="ml-auto text-subhead font-semibold tabular-nums">{money(m.discountType === "none" ? m.basePrice : effectivePrice(m.basePrice, m))} / meal</span>;
  return (
    <div className="flex flex-col gap-6">
      {plans.length > 1 ? (
        <ChoiceGroup label="Plan" value={s.planKey ?? ""} onChange={(key) => f.set({ planKey: key, mealSizeId: "", mealSlots: plans.find((x) => x.key === key)?.offeredSlots ?? [] })} className="c-seg w-full">
          {plans.map((x) => <SegmentOption key={x.key} value={x.key}>{x.name.replace(/\s*plan$/i, "")}</SegmentOption>)}
        </ChoiceGroup>
      ) : null}

      {only && shown ? (
        <div className="flex flex-col gap-3">
          <div role="group" aria-label="Meal size" className="flex items-center justify-between gap-3">
            <span className="flex min-w-0 flex-col items-start gap-1">
              <span className="text-headline leading-tight font-semibold">{shown.name}</span>
              {kcal(shown)}
            </span>
            {price(shown)}
          </div>
          {/* A cart already on a closed trial keeps the choice, or it could never leave it. */}
          {trialSize && (trial || f.isTrial) ? (
            <div className="flex">
              <PillToggle on={f.isTrial} onClick={() => f.set({ mealSizeId: f.isTrial ? only.publicId : trialSize.publicId })}>Try a trial first</PillToggle>
            </div>
          ) : null}
        </div>
      ) : (
        <ChoiceGroup label="Meal size" value={s.mealSizeId} onChange={(mealSizeId) => f.set({ mealSizeId })} className="flex flex-col gap-3">
          {sizes.map((m) => (
            <Choice key={m.publicId} value={m.publicId} className="w-full p-4">
              <span className="flex min-w-0 flex-col items-start gap-1">
                <span className="text-headline leading-tight font-semibold">{m.name}</span>
                {kcal(m)}
                {m.trial ? <Pill tone="vac" size="sm">Trial</Pill> : null}
              </span>
              {price(m)}
            </Choice>
          ))}
        </ChoiceGroup>
      )}

      {f.isTrial ? (
        trial ? (
          <section className="flex flex-col gap-2">
            <Heading>Trial meals</Heading>
            <div className="flex items-center justify-between gap-3">
              <Stepper label="trial meals" value={s.trialDays ?? trial.minMeals} min={trial.minMeals} max={trial.maxMeals} onChange={f.setTrialMeals} />
              <p className="text-footnote text-muted-foreground">{trial.minMeals} to {trial.maxMeals}</p>
            </div>
            <p className="text-footnote text-muted-foreground">One delivery on your start date</p>
          </section>
        ) : (
          <Notice>Trial meals are not open right now.</Notice>
        )
      ) : (
        <>
          <section className="flex flex-col gap-2">
            <Heading>Meals a week</Heading>
            {picks.length ? (
              <div role="group" aria-label="Quick picks" className="flex gap-2">
                {picks.map((n) => (
                  <PillToggle key={n} on={f.mealsPerWeek === n} onClick={() => f.setMealsPerWeek(n)}>{n}</PillToggle>
                ))}
              </div>
            ) : null}
            <div className="flex items-center justify-between gap-3">
              <Stepper label="meals a week" value={f.mealsPerWeek} min={min} max={max} onChange={f.setMealsPerWeek} />
              <p className="text-footnote text-muted-foreground">{min} to {max}</p>
            </div>
          </section>
          {catalog.durations?.length ? (
            <section className="flex flex-col gap-2">
              <Heading>How many weeks</Heading>
              <div role="group" aria-label="Weeks" className="flex gap-2">
                {catalog.durations.map((d) => (
                  <PillToggle key={d.weeks} on={s.durationWeeks === d.weeks} onClick={() => f.set({ durationWeeks: d.weeks })}>{d.weeks}</PillToggle>
                ))}
              </div>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
