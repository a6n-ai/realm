import { addDays, fromIso, isDeliveryDay, toIso } from "../plan-builder";
import { type BusinessRules, DEFAULT_RULES, dayNumbers, deliveryDaysLabel, orderRules, sortedWeekdays, type WeekdayCode } from "../rules";

/** `custom`: the customer picks the first and last day, and `days` is the fewest delivery days. */
export type PeriodUnit = "days" | "weeks" | "custom";
export type OrderPeriod = {
  id: string; label: string; days: number; unit: PeriodUnit;
  daySets: WeekdayCode[][]; maxCount: number; sortOrder: number; active: boolean;
  maxPauses: number | null; maxPauseDaysTotal: number | null; maxPauseStretchDays: number | null;
};
/** `set` is setKey(codes). `start` and `end` count only for a custom period. */
export type PeriodPick = { period: string; set: string; count: number; start?: string; end?: string };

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
  if (p.unit === "custom") return `Custom dates, at least ${p.days} ${p.days === 1 ? "day" : "days"}`;
  return `${p.days} ${p.days === 1 ? p.unit.slice(0, -1) : p.unit}`;
}

/** A real calendar day written YYYY-MM-DD, else null. */
export function parseIso(raw: unknown): Date | null {
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const d = fromIso(raw);
  return Number.isNaN(d.getTime()) || toIso(d) !== raw ? null : d;
}

/** Delivery days from `start` to `end`, both included. Stops one past the most a plan can have, so a far end date stays cheap. */
export function countDeliveryDays(start: string | undefined, end: string | undefined, rules: BusinessRules): number {
  const last = parseIso(end);
  let n = 0;
  for (let d = parseIso(start); d && last && d <= last && n <= MAX_PLAN_DAYS; d = addDays(d, 1)) if (isDeliveryDay(d, rules)) n++;
  return n;
}

/** Why custom dates cannot be sold yet, in the customer's words. */
export function rangeHint(min: number, days: number): string {
  if (days > MAX_PLAN_DAYS) return `Pick ${MAX_PLAN_DAYS} days or fewer`;
  const more = min - days;
  return more > 0 ? `Pick ${more} more ${more === 1 ? "day" : "days"}` : "Pick your last day";
}

const offeredSet = (p: OrderPeriod, set: string | undefined): WeekdayCode[] | null => {
  const codes = p.daySets.find((s) => s.length > 0 && setKey(s) === set);
  return codes ? sortedWeekdays(codes) : null;
};

const offeredCount = (p: OrderPeriod, count: number | undefined): count is number => Number.isInteger(count) && count! >= 1 && count! <= p.maxCount;

/** null on any part the period does not offer: the day count is only ever derived here. Custom dates need the kitchen's `rules` for its holidays. */
export function resolvePick(periods: readonly OrderPeriod[], pick: Partial<PeriodPick>, rules?: BusinessRules): { period: OrderPeriod; codes: WeekdayCode[]; count: number; days: number } | null {
  const period = periods.find((p) => p.active && p.id === pick.period);
  if (!period) return null;
  const codes = offeredSet(period, pick.set);
  if (!codes) return null;
  const custom = period.unit === "custom";
  const count = custom ? 1 : pick.count;
  if (!offeredCount(period, count)) return null;
  const days = custom ? (rules ? countDeliveryDays(pick.start, pick.end, orderRules(rules, codes)) : 0) : deliveryDayCount(period, codes, count);
  return days >= (custom ? Math.max(1, period.days) : 1) && days <= MAX_PLAN_DAYS ? { period, codes, count, days } : null;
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
