import { DEFAULT_RULES, dayNumbers, deliveryDaysLabel, sortedWeekdays, type WeekdayCode } from "../rules";

export type PeriodUnit = "days" | "weeks";
export type OrderPeriod = {
  id: string; label: string; days: number; unit: PeriodUnit;
  daySets: WeekdayCode[][]; maxCount: number; sortOrder: number; active: boolean;
  maxPauses: number | null; maxPauseDaysTotal: number | null; maxPauseStretchDays: number | null;
};
/** `set` is setKey(codes). */
export type PeriodPick = { period: string; set: string; count: number };

export const MAX_PLAN_DAYS = 312;
/** A day set as a URL, a link or a request carries it. */
export const SET_PATTERN = /^[a-z]{3}(,[a-z]{3}){0,6}$/;

export const DAY_SET_PRESETS: { label: string; codes: WeekdayCode[] }[] = [
  { label: "Mon–Fri", codes: ["mon", "tue", "wed", "thu", "fri"] },
  { label: "Mon–Sat", codes: ["mon", "tue", "wed", "thu", "fri", "sat"] },
  { label: "Every day", codes: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] },
];

export function setKey(codes: readonly string[]): string {
  return sortedWeekdays(codes).join(",");
}

export function deliveryDayCount(p: Pick<OrderPeriod, "days" | "unit">, codes: readonly string[], count: number): number {
  return p.days * (p.unit === "weeks" ? codes.length : 1) * count;
}

export function daySetLabel(codes: readonly string[]): string {
  const label = deliveryDaysLabel({ ...DEFAULT_RULES, deliveryDays: dayNumbers(codes) });
  return label === "every day" ? "Every day" : label;
}

export function lengthLabel(p: Pick<OrderPeriod, "days" | "unit">): string {
  return `${p.days} ${p.days === 1 ? p.unit.slice(0, -1) : p.unit}`;
}

const offeredSet = (p: OrderPeriod, set: string | undefined): WeekdayCode[] | null => {
  const codes = p.daySets.find((s) => s.length > 0 && setKey(s) === set);
  return codes ? sortedWeekdays(codes) : null;
};

const offeredCount = (p: OrderPeriod, count: number | undefined): count is number => Number.isInteger(count) && count! >= 1 && count! <= p.maxCount;

/** null on any part the period does not offer: the day count is only ever derived here. */
export function resolvePick(periods: readonly OrderPeriod[], pick: Partial<PeriodPick>): { period: OrderPeriod; codes: WeekdayCode[]; count: number; days: number } | null {
  const period = periods.find((p) => p.active && p.id === pick.period);
  if (!period) return null;
  const codes = offeredSet(period, pick.set);
  const { count } = pick;
  if (!codes || !offeredCount(period, count)) return null;
  const days = deliveryDayCount(period, codes, count);
  return days >= 1 && days <= MAX_PLAN_DAYS ? { period, codes, count, days } : null;
}

/** Keeps each valid part, else the first active period by sort order, its first set, count 1. */
export function defaultPick(periods: readonly OrderPeriod[], pick: Partial<PeriodPick>): PeriodPick | null {
  const active = periods.filter((p) => p.active && p.daySets.length > 0).sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label));
  const period = active.find((p) => p.id === pick.period) ?? active[0];
  if (!period) return null;
  const codes = offeredSet(period, pick.set) ?? sortedWeekdays(period.daySets[0]);
  const count = offeredCount(period, pick.count) && deliveryDayCount(period, codes, pick.count) <= MAX_PLAN_DAYS ? pick.count : 1;
  return { period: period.id, set: setKey(codes), count };
}

/** The pick that buys `days` delivery days on these weekdays again; null when no period on sale does. */
export function pickForDays(periods: readonly OrderPeriod[], codes: readonly string[], days: number): PeriodPick | null {
  const set = setKey(codes);
  for (const p of [...periods].sort((a, b) => a.sortOrder - b.sortOrder)) {
    for (let count = 1; count <= p.maxCount; count++) {
      if (resolvePick([p], { period: p.id, set, count })?.days === days) return { period: p.id, set, count };
    }
  }
  return null;
}
