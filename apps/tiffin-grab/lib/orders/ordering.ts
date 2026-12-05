import { WEEK_DAYS, type DayOfWeek, type Ordering } from "@/db/schema/enums";
import type { Unit } from "@/lib/deliveries/view";

export function isQuantityOrder(o: { ordering: Ordering }): boolean {
  return o.ordering === "quantity";
}

const mondayFirst = (days: readonly DayOfWeek[]) => [...days].sort((a, b) => WEEK_DAYS.indexOf(a) - WEEK_DAYS.indexOf(b));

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
