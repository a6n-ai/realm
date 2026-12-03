import { round2 } from "@foundry/commons/util/money";
/**
 * Daily profitability math. Cash (payments captured that day) is deliberately
 * a different number from revenue (plan total allocated onto delivered tiffins).
 * A 20-tiffin plan paid in January and delivered across January+February earns
 * half its value in each month — even though January's cash is the full amount.
 * Revenue excludes tax; cash is what the customer paid, tax included.
 */
import { daysInMonth, monthBounds, zonedRangeMs } from "@/lib/dates/epoch-window";
import { addDaysIso, isoToUtcDate, mondayOfIso } from "@foundry/commons/util/dates";

export type ProfitabilityAssumptions = {
  driverCostPerTiffin: number;
  otherCostPerTiffin: number;
  marketingMonthly: number;
  salaryMonthly: number;
  otherMonthly: number;
  /** Margin the Estimate recommends staying at or above, as a % of the pre-tax total after discounts. */
  targetMarginPct: number;
  /** Below this margin staff see a loss warning; it never blocks a discount. */
  minMarginPct: number;
};

export const ZERO_ASSUMPTIONS: ProfitabilityAssumptions = {
  driverCostPerTiffin: 0,
  otherCostPerTiffin: 0,
  marketingMonthly: 0,
  salaryMonthly: 0,
  otherMonthly: 0,
  targetMarginPct: 25,
  minMarginPct: 0,
};

const KEYS = Object.keys(ZERO_ASSUMPTIONS) as (keyof ProfitabilityAssumptions)[];

function asNonNeg(n: unknown): number {
  const v = typeof n === "number" ? n : Number(n);
  if (!Number.isFinite(v) || v < 0) return 0;
  return v;
}

export function parseAssumptions(raw: unknown): ProfitabilityAssumptions {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out = { ...ZERO_ASSUMPTIONS };
  // A key never saved keeps its default (margins default to 25% / 0%, costs to 0).
  for (const k of KEYS) out[k] = src[k] == null ? ZERO_ASSUMPTIONS[k] : asNonNeg(src[k]);
  return out;
}

export type Grain = "daily" | "weekly" | "monthly";

export function addMonths(monthIso: string, delta: number): string {
  const [y, m] = monthIso.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** The calendar range a month/grain nav selection shows: one month, or the 12 months ending at it. */
export function rangeFor(month: string, grain: Grain): { from: string; to: string } {
  if (grain === "monthly") return { from: `${addMonths(month, -11)}-01`, to: monthBounds(month).to };
  return monthBounds(month);
}

/** The nav range replaces the scope's default month unless the URL carries an explicit from/to. */
export function navScope<S extends { tz: string; fromMs: number; toMs: number }>(
  scope: S,
  explicitRange: boolean,
  month: string,
  grain: Grain,
): S {
  if (explicitRange) return scope;
  const r = rangeFor(month, grain);
  const { from, to } = zonedRangeMs(r.from, r.to, scope.tz);
  return { ...scope, fromMs: from, toMs: to };
}

export function periodKey(isoDate: string, grain: Grain): string {
  switch (grain) {
    case "daily":
      return isoDate;
    case "weekly":
      return mondayOfIso(isoDate);
    case "monthly":
      return isoDate.slice(0, 7);
    default: {
      const _exhaustive: never = grain;
      return _exhaustive;
    }
  }
}

const MONTH_LABEL = new Intl.DateTimeFormat("en-CA", { month: "short", year: "numeric", timeZone: "UTC" });
const DAY_LABEL = new Intl.DateTimeFormat("en-CA", { month: "short", day: "numeric", timeZone: "UTC" });

/** `range` keeps a week's label inside the filtered dates: the days outside it are not in its numbers. */
export function periodLabel(key: string, grain: Grain, range?: { from: string; to: string }): string {
  switch (grain) {
    case "daily":
      return DAY_LABEL.format(isoToUtcDate(key));
    case "weekly": {
      const sunday = addDaysIso(key, 6);
      const start = range && range.from > key ? range.from : key;
      const end = range && range.to < sunday ? range.to : sunday;
      const first = DAY_LABEL.format(isoToUtcDate(start));
      return start === end ? first : `${first} – ${DAY_LABEL.format(isoToUtcDate(end))}`;
    }
    case "monthly":
      return MONTH_LABEL.format(isoToUtcDate(`${key}-01`));
    default: {
      const _exhaustive: never = grain;
      return _exhaustive;
    }
  }
}

export type DailyFacts = {
  date: string;
  tiffins: number;
  /** Earned on orders whose payment has settled. Excludes tax. */
  revenue: number;
  cashCollected: number;
  /**
   * Value of tiffins delivered on orders that are not paid yet. Kept out of
   * `revenue` and profit until the payment settles; their costs are already in.
   */
  unpaidRevenue?: number;
  /** Internal food cost of the day's delivered tiffins (see food-cost.service). */
  foodCost?: number;
  /** Coupon discounts on the day's paid tiffins. Already out of `revenue`: shown, never subtracted again. */
  coupons?: number;
  /** List price of the day's paid tiffins, before any discount. */
  listValue?: number;
  /** Plan-length and delivery-schedule discounts on those tiffins. Already out of `revenue`, like coupons. */
  planDiscounts?: number;
};

export type ProfitRow = Omit<DailyFacts, "unpaidRevenue" | "foodCost" | "coupons" | "listValue" | "planDiscounts"> & {
  unpaidRevenue: number;
  coupons: number;
  listValue: number;
  planDiscounts: number;
  food: number;
  driver: number;
  marketing: number;
  salaries: number;
  other: number;
  costs: number;
  profit: number;
  marginPct: number | null;
};

function allocatedForDate(assumptions: ProfitabilityAssumptions, isoDate: string) {
  const y = Number(isoDate.slice(0, 4));
  const m = Number(isoDate.slice(5, 7));
  const days = daysInMonth(y, m);
  return {
    marketing: assumptions.marketingMonthly / days,
    salaries: assumptions.salaryMonthly / days,
    otherMonthly: assumptions.otherMonthly / days,
  };
}

export function decorateDay(facts: DailyFacts, assumptions: ProfitabilityAssumptions): ProfitRow {
  const allocated = allocatedForDate(assumptions, facts.date);
  const food = facts.foodCost ?? 0;
  const driver = facts.tiffins * assumptions.driverCostPerTiffin;
  const other = allocated.otherMonthly + facts.tiffins * assumptions.otherCostPerTiffin;
  const costs = food + driver + allocated.marketing + allocated.salaries + other;
  const profit = facts.revenue - costs;
  const marginPct = facts.revenue > 0 ? round2((profit / facts.revenue) * 100) : null;
  return {
    date: facts.date,
    tiffins: facts.tiffins,
    revenue: round2(facts.revenue),
    cashCollected: round2(facts.cashCollected),
    unpaidRevenue: round2(facts.unpaidRevenue ?? 0),
    coupons: round2(facts.coupons ?? 0),
    listValue: round2(facts.listValue ?? 0),
    planDiscounts: round2(facts.planDiscounts ?? 0),
    food: round2(food),
    driver: round2(driver),
    marketing: round2(allocated.marketing),
    salaries: round2(allocated.salaries),
    other: round2(other),
    costs: round2(costs),
    profit: round2(profit),
    marginPct,
  };
}

export function rollup(rows: ProfitRow[], grain: Grain): ProfitRow[] {
  if (grain === "daily") return rows;
  const buckets = new Map<string, ProfitRow[]>();
  for (const r of rows) {
    const k = periodKey(r.date, grain);
    const list = buckets.get(k) ?? [];
    list.push(r);
    buckets.set(k, list);
  }
  return [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, group]) => sumRows(key, group));
}

function sumRows(date: string, group: ProfitRow[]): ProfitRow {
  const tiffins = group.reduce((s, r) => s + r.tiffins, 0);
  const revenue = round2(group.reduce((s, r) => s + r.revenue, 0));
  const cashCollected = round2(group.reduce((s, r) => s + r.cashCollected, 0));
  const unpaidRevenue = round2(group.reduce((s, r) => s + r.unpaidRevenue, 0));
  const coupons = round2(group.reduce((s, r) => s + r.coupons, 0));
  const listValue = round2(group.reduce((s, r) => s + r.listValue, 0));
  const planDiscounts = round2(group.reduce((s, r) => s + r.planDiscounts, 0));
  const food = round2(group.reduce((s, r) => s + r.food, 0));
  const driver = round2(group.reduce((s, r) => s + r.driver, 0));
  const marketing = round2(group.reduce((s, r) => s + r.marketing, 0));
  const salaries = round2(group.reduce((s, r) => s + r.salaries, 0));
  const other = round2(group.reduce((s, r) => s + r.other, 0));
  const costs = round2(food + driver + marketing + salaries + other);
  const profit = round2(revenue - costs);
  return {
    date,
    tiffins,
    revenue,
    cashCollected,
    unpaidRevenue,
    coupons,
    listValue,
    planDiscounts,
    food,
    driver,
    marketing,
    salaries,
    other,
    costs,
    profit,
    marginPct: revenue > 0 ? round2((profit / revenue) * 100) : null,
  };
}

export type ProfitabilityKpis = {
  cashCollected: number;
  revenue: number;
  unpaidRevenue: number;
  coupons: number;
  listValue: number;
  planDiscounts: number;
  costs: number;
  profit: number;
  marginPct: number | null;
  profitPerTiffin: number | null;
  tiffins: number;
};

export function kpis(rows: ProfitRow[]): ProfitabilityKpis {
  const tiffins = rows.reduce((s, r) => s + r.tiffins, 0);
  const cashCollected = round2(rows.reduce((s, r) => s + r.cashCollected, 0));
  const revenue = round2(rows.reduce((s, r) => s + r.revenue, 0));
  const unpaidRevenue = round2(rows.reduce((s, r) => s + r.unpaidRevenue, 0));
  const coupons = round2(rows.reduce((s, r) => s + r.coupons, 0));
  const listValue = round2(rows.reduce((s, r) => s + r.listValue, 0));
  const planDiscounts = round2(rows.reduce((s, r) => s + r.planDiscounts, 0));
  const costs = round2(rows.reduce((s, r) => s + r.costs, 0));
  const profit = round2(revenue - costs);
  return {
    cashCollected,
    revenue,
    unpaidRevenue,
    coupons,
    listValue,
    planDiscounts,
    costs,
    profit,
    marginPct: revenue > 0 ? round2((profit / revenue) * 100) : null,
    profitPerTiffin: tiffins > 0 ? round2(profit / tiffins) : null,
    tiffins,
  };
}

export type CostPart = { label: string; value: number };

/** Total costs by kind (five parts, so the donut never folds). */
export type FreeTiffinCost = { tiffins: number; food: number; driver: number; other: number };

/** List price less discounts that is not in revenue: part payments and refunds. Zero when every order paid in full. */
export function revenueShortfall(k: Pick<ProfitabilityKpis, "listValue" | "planDiscounts" | "coupons" | "revenue">): number {
  return round2(k.listValue - k.planDiscounts - k.coupons - k.revenue);
}

/** Cost of the free tiffins, already inside Food, Driver and Other; the waterfall pulls it out as its own bar. */
export function freeTiffinCost(
  days: { freeFood: number; freeTiffins: number }[],
  a: Pick<ProfitabilityAssumptions, "driverCostPerTiffin" | "otherCostPerTiffin">,
): FreeTiffinCost {
  const tiffins = round2(days.reduce((s, d) => s + d.freeTiffins, 0));
  return {
    tiffins,
    food: round2(days.reduce((s, d) => s + d.freeFood, 0)),
    driver: round2(tiffins * a.driverCostPerTiffin),
    other: round2(tiffins * a.otherCostPerTiffin),
  };
}

export function costBreakdown(rows: ProfitRow[]): CostPart[] {
  const sum = (k: "food" | "driver" | "marketing" | "salaries" | "other") => round2(rows.reduce((s, r) => s + r[k], 0));
  return [
    { label: "Food", value: sum("food") },
    { label: "Driver", value: sum("driver") },
    { label: "Marketing", value: sum("marketing") },
    { label: "Salaries", value: sum("salaries") },
    { label: "Other", value: sum("other") },
  ];
}
