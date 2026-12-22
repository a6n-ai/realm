import { WEEK_DAYS, type DayOfWeek, type Ordering } from "@/db/schema/enums";
import type { Unit } from "@/lib/deliveries/view";
import type { CategoryRules } from "@/lib/catalog/category-rules";
export type { DraftDishPick } from "@/db/schema/orders.types";
import { subscriptionDeliveryDates } from "@/lib/deliveries/schedule/delivery-dates";

export function isQuantityOrder(o: { ordering: Ordering }): boolean {
  return o.ordering === "quantity";
}

export const mondayFirst = (days: readonly DayOfWeek[]) => [...days].sort((a, b) => WEEK_DAYS.indexOf(a) - WEEK_DAYS.indexOf(b));

export const weeklyUnitsOf = (split: readonly number[] | null): number => (split ?? []).reduce((sum, n) => sum + n, 0);

/** `split` is Monday-first: entry i belongs to the i-th delivery weekday counted from Monday. The only reader of that order. */
export function unitsByWeekday(split: readonly number[], deliveryWeekdays: readonly DayOfWeek[]): Partial<Record<DayOfWeek, number>> {
  return Object.fromEntries(mondayFirst(deliveryWeekdays).map((day, i) => [day, split[i] ?? 0]));
}

export const unitCount = (n: number, unit: Unit): string => `${n} ${unit}${n === 1 ? "" : "s"}`;

/** "Wed 3 · Sun 4", Monday first. */
export function splitLabel(split: readonly number[], deliveryWeekdays: readonly DayOfWeek[]): string {
  const units = unitsByWeekday(split, deliveryWeekdays);
  return mondayFirst(deliveryWeekdays).map((day) => `${day[0]!.toUpperCase()}${day.slice(1)} ${units[day]}`).join(" · ");
}

/** Returns Monday-first units; the extra meals go to the first deliveries counted from `weekStartDay`. */
export function evenSplit(total: number, deliveryWeekdays: readonly DayOfWeek[], weekStartDay: "mon" | "sun"): number[] {
  const start = WEEK_DAYS.indexOf(weekStartDay);
  const position = (day: DayOfWeek) => (WEEK_DAYS.indexOf(day) - start + 7) % 7;
  const inWeekOrder = [...deliveryWeekdays].sort((a, b) => position(a) - position(b));
  const base = Math.floor(total / inWeekOrder.length);
  const extra = total % inWeekOrder.length;
  return mondayFirst(deliveryWeekdays).map((day) => base + (inWeekOrder.indexOf(day) < extra ? 1 : 0));
}

export function splitError(split: readonly number[], rules: { deliveryDays: number; min: number; max: number; trial: boolean }): string | null {
  if (!split.every(Number.isInteger)) return "Meals must be whole numbers";
  if (rules.trial && split.length !== 1) return "A trial is a single delivery";
  if (!rules.trial && split.length !== rules.deliveryDays) return "Choose meals for each delivery day";
  if (split.some((n) => n < 1)) return "Each delivery needs at least 1 meal";
  const total = split.reduce((sum, n) => sum + n, 0);
  if (total < rules.min || total > rules.max) return `Pick ${rules.min} to ${rules.max} meals a week`;
  return null;
}

/** The deliveries of a meal plan with their meals; checkout and `materializeDeliveries` share it. `unitsPerDelivery` is Monday-first. */
export function plannedMealDeliveries(
  o: { startDate: string; durationWeeks: number; unitsPerDelivery: readonly number[]; trial: boolean },
  deliveryWeekdays: readonly DayOfWeek[],
): { date: string; units: number }[] {
  const dates = subscriptionDeliveryDates({ startDate: o.startDate, durationWeeks: o.durationWeeks, deliveryDays: [...deliveryWeekdays] });
  if (o.trial) return dates.slice(0, 1).map((d) => ({ date: d.dateIso, units: o.unitsPerDelivery[0]! }));
  const units = unitsByWeekday(o.unitsPerDelivery, deliveryWeekdays);
  return dates.map((d) => ({ date: d.dateIso, units: units[d.dayOfWeek]! }));
}

/** Monday-first split that fits the delivery days and the weekly limits: a valid one is kept, any other is refit from its total. */
export function fitSplit(
  split: readonly number[] | undefined,
  deliveryWeekdays: readonly DayOfWeek[],
  rules: Pick<CategoryRules, "limits" | "weekStartDay">,
): number[] {
  if (!deliveryWeekdays.length) return [];
  const { limits } = rules;
  if (split && splitError(split, { deliveryDays: deliveryWeekdays.length, ...limits, trial: false }) === null) return [...split];
  const total = weeklyUnitsOf(split ?? null) || limits.min;
  const floor = Math.max(limits.min, deliveryWeekdays.length);
  return evenSplit(Math.min(Math.max(total, floor), limits.max), deliveryWeekdays, rules.weekStartDay);
}

export function moveMeal(split: readonly number[], from: number, to: number): number[] {
  if (from === to || (split[from] ?? 0) <= 1) return [...split];
  return split.map((n, i) => (i === from ? n - 1 : i === to ? n + 1 : n));
}

/** A meal trial's `maxDays` counts meals: no day picker, a stepper from mealMin to mealMax. */
export function trialMode(quantity: boolean, maxDays: number | null, minUnits: number | null): { multiDay: boolean; mealMin: number; mealMax: number } {
  return { multiDay: !quantity && (maxDays ?? 0) > 1, mealMin: minUnits ?? 1, mealMax: maxDays ?? 0 };
}
