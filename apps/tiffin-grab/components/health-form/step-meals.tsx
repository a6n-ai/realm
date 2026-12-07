"use client";

import { useFormatMoney } from "@/components/app-currency";
import { Choice, ChoiceGroup, Notice, Pill, PillToggle, SegmentOption, Stepper } from "@/components/kit";
import { selectablePlans } from "@/components/wizard/plan-filter";
import { listableMealSizes } from "@/lib/catalog/types";
import { effectivePrice } from "@/lib/pricing";
import type { HealthFormProps, HealthFormState } from "./use-health-form";

const Heading = ({ children }: { children: string }) => <h3 className="text-subhead font-semibold">{children}</h3>;

export function StepMeals({ f, p }: { f: HealthFormState; p: HealthFormProps }) {
  const { catalog, rules, trial } = p;
  const { s } = f;
  const money = useFormatMoney();
  const plans = selectablePlans(catalog);
  const sizes = listableMealSizes(catalog.mealSizes).filter((m) => m.planKey === s.planKey);
  const { min, max } = rules.limits;
  return (
    <div className="flex flex-col gap-6">
      {plans.length > 1 ? (
        <ChoiceGroup label="Plan" value={s.planKey ?? ""} onChange={(key) => f.set({ planKey: key, mealSizeId: "", mealSlots: plans.find((x) => x.key === key)?.offeredSlots ?? [] })} className="c-seg w-full">
          {plans.map((x) => <SegmentOption key={x.key} value={x.key}>{x.name.replace(/\s*plan$/i, "")}</SegmentOption>)}
        </ChoiceGroup>
      ) : null}

      <ChoiceGroup label="Meal size" value={s.mealSizeId} onChange={(mealSizeId) => f.set({ mealSizeId })} className="flex flex-col gap-3">
        {sizes.map((m) => (
          <Choice key={m.publicId} value={m.publicId} className="w-full p-4">
            <span className="flex min-w-0 flex-col items-start gap-1">
              <span className="text-headline leading-tight font-semibold">{m.name}</span>
              {m.kcalMax > 0 ? <span className="text-footnote text-muted-foreground tabular-nums">{m.kcalMin} to {m.kcalMax} kcal</span> : null}
              {m.trial ? <Pill tone="vac" size="sm">Trial</Pill> : null}
            </span>
            <span className="ml-auto text-subhead font-semibold tabular-nums">{money(m.discountType === "none" ? m.basePrice : effectivePrice(m.basePrice, m))} / meal</span>
          </Choice>
        ))}
      </ChoiceGroup>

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
