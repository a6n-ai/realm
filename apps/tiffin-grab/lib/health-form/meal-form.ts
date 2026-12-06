import type { DayOfWeek, PlanType } from "@/db/schema/enums";
import { categoryRules, type CategoryRules } from "@/lib/catalog/category-rules";
import { TEMPLATES } from "@/lib/catalog/templates";
import type { ClientCatalogSnapshot } from "@/lib/catalog/types";
import { formatDateOnly } from "@/lib/format/datetime";
import { weekStartFor } from "@/lib/menu/week";
import { plannedMealDeliveries, splitError, splitLabel, trialMode, unitCount, weeklyUnitsOf, type DraftDishPick } from "@/lib/orders/ordering";
import type { TrialSettings } from "@/lib/trial/schedule";
import { selectableFrequencies, selectionFoodCategory, selectionIsTrial, type WizardSelections } from "@/lib/wizard/selections";

export type ReleasedMealWeek = { weekStart: string; dishes: { publicId: string; name: string; planKey: string }[] };

export type HealthTrial = { minMeals: number; maxMeals: number; weekdays: DayOfWeek[] } | null;

export function healthTrial(t: TrialSettings): HealthTrial {
  if ((t.maxDays ?? 0) < 1 || !t.weekdays.length) return null;
  const { mealMin, mealMax } = trialMode(true, t.maxDays, t.minUnits);
  return { minMeals: mealMin, maxMeals: mealMax, weekdays: t.weekdays as DayOfWeek[] };
}

export const formKind = (mode: PlanType | null | undefined): "health" | "wizard" => (TEMPLATES[mode ?? "tiffin"].ordering === "quantity" ? "health" : "wizard");

export function mealOptions(catalog: ClientCatalogSnapshot, s: WizardSelections) {
  return selectableFrequencies(catalog, s).filter((f) => (f.weekdays?.length ?? 0) <= 2);
}

export type HealthStep = "meals" | "delivery" | "dishes";

export const healthSteps = (o: { trial: boolean; dishes: boolean }): HealthStep[] => (o.dishes ? ["meals", "delivery", "dishes"] : ["meals", "delivery"]);

const dateLabel = (iso: string) => formatDateOnly(iso, { mode: "weekdayMd" });

export function mealStepReason(
  step: HealthStep,
  catalog: ClientCatalogSnapshot,
  s: WizardSelections,
  o: { rules: CategoryRules; trial: HealthTrial; isTrial: boolean; mealsPerWeek: number; planned: { date: string; units: number }[] },
): string | null {
  const { min, max } = o.rules.limits;
  if (step === "meals") {
    if (s.mealSizeId === "") return "Pick a meal size.";
    if (o.isTrial) {
      if (!o.trial) return "Trial meals are not open.";
      const n = s.trialDays ?? 0;
      return n < o.trial.minMeals || n > o.trial.maxMeals ? `Pick ${o.trial.minMeals} to ${o.trial.maxMeals} trial meals.` : null;
    }
    if (catalog.durations?.length && !catalog.durations.some((d) => d.weeks === s.durationWeeks)) return "Choose how many weeks.";
    return o.mealsPerWeek < min || o.mealsPerWeek > max ? `Pick ${min} to ${max} meals a week.` : null;
  }
  if (step === "delivery") {
    if (!o.isTrial) {
      const row = mealOptions(catalog, s).find((f) => f.key === s.frequencyKey);
      if (!row) return "Choose a delivery day.";
      const err = splitError(s.unitsPerDelivery ?? [], { deliveryDays: row.weekdays!.length, min, max, trial: false });
      if (err) return `${err}.`;
    }
    return s.startDate ? null : "Choose your first delivery.";
  }
  const spent = new Map<number, number>();
  for (const p of s.dishPicks ?? []) spent.set(p.delivery, (spent.get(p.delivery) ?? 0) + p.quantity);
  for (const [delivery, n] of spent) {
    const d = o.planned[delivery];
    if (d && n > d.units) return `Too many meals chosen for ${dateLabel(d.date)}.`;
  }
  return null;
}

export function dishDeliveries(
  planned: { date: string; units: number }[],
  weeks: ReleasedMealWeek[],
  meal: { items: { planKey?: string }[] } | undefined,
  template: PlanType,
): { delivery: number; date: string; units: number; dishes: ReleasedMealWeek["dishes"] }[] {
  const released = new Map(weeks.map((w) => [w.weekStart, w]));
  const keys = new Set((meal?.items ?? []).flatMap((i) => (i.planKey ? [i.planKey] : [])));
  return planned.flatMap((p, delivery) => {
    const dishes = released.get(weekStartFor(p.date, template))?.dishes.filter((d) => keys.has(d.planKey)) ?? [];
    return dishes.length ? [{ delivery, date: p.date, units: p.units, dishes }] : [];
  });
}

export function setDishPick(picks: readonly DraftDishPick[], delivery: number, dishId: string, quantity: number): DraftDishPick[] {
  const same = (p: DraftDishPick) => p.delivery === delivery && p.dishId === dishId;
  const next = picks.some(same) ? picks.map((p) => (same(p) ? { ...p, quantity } : p)) : [...picks, { delivery, dishId, quantity }];
  return next.filter((p) => p.quantity > 0);
}

/** `pickedFor` is the date each delivery index had when its picks were made; a moved delivery loses them. */
export function prunePicks(picks: readonly DraftDishPick[], offered: ReturnType<typeof dishDeliveries>, pickedFor: readonly string[]): DraftDishPick[] {
  const byDelivery = new Map(offered.map((o) => [o.delivery, o]));
  const room = new Map<number, number>();
  return picks.flatMap((p) => {
    const o = byDelivery.get(p.delivery);
    if (!o || pickedFor[p.delivery] !== o.date || !o.dishes.some((d) => d.publicId === p.dishId)) return [];
    const quantity = Math.min(p.quantity, room.get(o.delivery) ?? o.units);
    room.set(o.delivery, (room.get(o.delivery) ?? o.units) - quantity);
    return quantity > 0 ? [{ ...p, quantity }] : [];
  });
}

export function mealCheckoutFacts(catalog: ClientCatalogSnapshot, s: WizardSelections, names: Record<string, string>) {
  if (categoryRules(catalog, selectionFoodCategory(catalog, s) ?? "tiffin").ordering !== "quantity") return null;
  const trial = selectionIsTrial(catalog, s);
  const weekdays = (catalog.frequencies.find((f) => f.key === s.frequencyKey)?.weekdays ?? []) as DayOfWeek[];
  const split = trial ? [s.trialDays ?? 0] : (s.unitsPerDelivery ?? []);
  const planned = s.startDate && weekdays.length
    ? plannedMealDeliveries({ startDate: s.startDate, durationWeeks: s.durationWeeks, unitsPerDelivery: split, trial }, weekdays)
    : [];
  const lines = new Map<number, string[]>();
  for (const p of s.dishPicks ?? []) lines.set(p.delivery, [...(lines.get(p.delivery) ?? []), `${names[p.dishId] ?? "Chosen dish"} × ${p.quantity}`]);
  return {
    perWeek: trial ? `${s.trialDays ?? 0} trial ${s.trialDays === 1 ? "meal" : "meals"}` : `${unitCount(weeklyUnitsOf(split), "meal")} a week`,
    split: trial || weekdays.length < 2 ? null : splitLabel(split, weekdays),
    total: (n: number) => unitCount(n, "meal"),
    dishes: [...lines].sort(([a], [b]) => a - b).flatMap(([delivery, picked]) => (planned[delivery] ? [{ date: dateLabel(planned[delivery].date), lines: picked }] : [])),
    firstArrives: "Your first meals arrive",
  };
}
