"use client";

import Image from "@/lib/web/image";
import { Check } from "lucide-react";
import { useFormatMoney } from "@/components/app-currency";
import { ChoiceGroup, Notice, Pill, SegmentOption } from "@/components/kit";
import { cn, FOCUS } from "@/components/kit/cn";
import { selectablePlans } from "@/components/wizard/plan-filter";
import { listableMealSizes } from "@/lib/catalog/types";
import { sizeChoice } from "@/lib/health-form/meal-form";
import { effectivePrice } from "@/lib/pricing";
import { StepStyle } from "@/components/wizard/steps/step-style";
import { Picked, plate, PRESS, SOFT } from "./picked";
import { MealCount } from "./meal-count";
import type { HealthFormProps, HealthFormState } from "./use-health-form";

export function StepMeals({ f, p }: { f: HealthFormState; p: HealthFormProps }) {
  const { catalog, rules, trial, section } = p;
  const { unit } = rules;
  const { s } = f;
  const money = useFormatMoney();
  const plans = selectablePlans(catalog);
  const sizes = listableMealSizes(catalog.mealSizes, s.mealSizeId).filter((m) => m.planKey === s.planKey);
  const { regular, trial: trialSize } = sizeChoice(catalog, s.planKey);
  // A quoted or renewed cart can hold a custom size, which the one-size line would misname.
  const only = regular.length === 1 && ["", regular[0]!.publicId, trialSize?.publicId].includes(s.mealSizeId) ? regular[0]! : null;
  const shown = only && f.isTrial && trialSize ? trialSize : only;
  const { min, max } = rules.limits;
  type Size = (typeof sizes)[number];
  const kcal = (m: Size) => (m.kcalMax > 0 ? <span className="-rotate-2 bg-(--hg-accent-fill) px-2.5 py-0.5 text-footnote font-semibold text-(--hg-ink) tabular-nums">{m.kcalMin} to {m.kcalMax} kcal</span> : null);
  const price = (m: Size) => (
    <>
      <span className="block text-headline leading-none font-extrabold tabular-nums">
        {money(f.result && m.publicId === s.mealSizeId ? f.result.perTiffinPrice : m.discountType === "none" ? m.basePrice : effectivePrice(m.basePrice, m))}
      </span>
      <span className="mt-0.5 block text-caption-2 leading-tight">a {unit}</span>
    </>
  );
  // The stock plates are chicken and fish; a section shows one of its own dishes from the menu, or none.
  const photo = section ? p.weeks.flatMap((w) => w.dishes).find((d) => d.photo && d.planKey === s.planKey)?.photo ?? null : plate(0);
  const pickPlan = (key: string) => f.set({ planKey: key, mealSizeId: "", mealSlots: plans.find((x) => x.key === key)?.offeredSlots ?? [] });
  const diet = plans.find((x) => x.key === s.planKey)?.dietPlanKey ?? "";
  const pickDiet = (key: string) => {
    const mine = plans.find((x) => x.dietPlanKey === key);
    if (mine) pickPlan(mine.key);
    else section!.onLeave(key, "");
  };
  return (
    <div className="flex flex-col gap-5">
      {section ? (
        <>
          <ChoiceGroup label="Diet" value={diet} onChange={pickDiet} className="c-seg w-full">
            {section.diets.map((x) => <SegmentOption key={x.key} value={x.key}>{x.name.replace(/\s*plan$/i, "")}</SegmentOption>)}
          </ChoiceGroup>
          <StepStyle styles={section.stylesFor(diet)} value={section.style} onChange={(key) => { if (key !== section.style) section.onLeave(diet, key); }} />
        </>
      ) : plans.length > 1 ? (
        <ChoiceGroup label="Plan" value={s.planKey ?? ""} onChange={pickPlan} className="c-seg w-full">
          {plans.map((x) => <SegmentOption key={x.key} value={x.key}>{x.name.replace(/\s*plan$/i, "")}</SegmentOption>)}
        </ChoiceGroup>
      ) : null}

      {only && shown ? (
        <div role="group" aria-label="Meal size" className={cn(SOFT, "relative mb-3 grid items-center gap-3.5 rounded-3xl bg-(--hg-field) p-3.5 pb-6 dark:bg-(--primary-wash)", photo ? "grid-cols-[7rem_minmax(0,1fr)]" : "min-h-24 pr-28 pl-5")}>
          {photo ? <Image src={photo} alt="" width={112} height={112} className="aspect-square rounded-full border-[6px] border-card object-cover" /> : null}
          <span className="flex min-w-0 flex-col items-start gap-2">
            <span className="text-title-2 leading-none font-extrabold tracking-[-0.02em]">{shown.name}</span>
            {kcal(shown)}
          </span>
          <span className={cn(SOFT, "absolute right-3 -bottom-5 grid size-20 rotate-[9deg] place-content-center rounded-full text-center")}>{price(shown)}</span>
        </div>
      ) : (
        <ChoiceGroup label="Meal size" value={s.mealSizeId} onChange={(mealSizeId) => f.set({ mealSizeId })} className="flex flex-col gap-3">
          {sizes.map((m, i) => (
            <SegmentOption
              key={m.publicId}
              value={m.publicId}
              className={cn(SOFT, PRESS, "group relative flex w-full cursor-pointer items-center gap-3 rounded-3xl p-3 text-left aria-checked:bg-(--hg-field) dark:aria-checked:bg-(--primary-wash)")}
            >
              {section ? null : <Image src={plate(i)} alt="" width={64} height={64} className="aspect-square shrink-0 rounded-full border-4 border-card object-cover" />}
              <span className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
                <span className="text-headline leading-tight font-extrabold">{m.name}</span>
                {kcal(m)}
                {m.trial ? <Pill tone="vac" size="sm">Trial</Pill> : null}
              </span>
              <span className="shrink-0 text-right">{price(m)}</span>
              <Picked />
            </SegmentOption>
          ))}
        </ChoiceGroup>
      )}

      {f.isTrial ? (
        trial ? (
          <section className="flex flex-col gap-2">
            <MealCount label={`Trial ${unit}s`} noun={`trial ${unit}s`} value={s.trialDays ?? trial.minMeals} min={trial.minMeals} max={trial.maxMeals} onChange={f.setTrialMeals} />
            <p className="px-1 text-footnote text-muted-foreground">One delivery on your start date</p>
          </section>
        ) : (
          <Notice>Trial meals are not open right now.</Notice>
        )
      ) : (
        <MealCount label={`${unit[0]!.toUpperCase()}${unit.slice(1)}s a week`} noun={`${unit}s a week`} value={f.mealsPerWeek} min={min} max={max} onChange={f.setMealsPerWeek} />
      )}

      {/* A cart already on a closed trial keeps the choice, or it could never leave it. */}
      {only && trialSize && (trial || f.isTrial) ? (
        <button
          type="button"
          role="checkbox"
          aria-checked={f.isTrial}
          aria-labelledby="health-trial"
          aria-describedby={trial ? "health-trial-note" : undefined}
          onClick={() => f.set({ mealSizeId: f.isTrial ? only.publicId : trialSize.publicId })}
          className={cn(FOCUS, PRESS, "flex w-full cursor-pointer items-center gap-3 rounded-3xl bg-(--primary-wash) p-3.5 text-left")}
        >
          <span aria-hidden className={cn("grid size-7 shrink-0 place-items-center rounded-lg border-2 border-primary", f.isTrial ? "bg-primary text-primary-foreground" : "bg-card")}>
            {f.isTrial ? <Check className="size-4" strokeWidth={3} /> : null}
          </span>
          <span className="min-w-0">
            <span id="health-trial" className="block font-semibold">Try a trial first</span>
            {trial ? <span id="health-trial-note" className="block text-footnote text-muted-foreground">{trial.minMeals} to {trial.maxMeals} {unit}s in one delivery</span> : null}
          </span>
        </button>
      ) : null}
    </div>
  );
}
