import { addDaysIso, daysBetween } from "@foundry/commons/util/dates";
import { sql, type SQL } from "drizzle-orm";
import type { AnalyticsSearch } from "./schemas";
import type { Permission } from "../auth/permissions";

/** What a tab reads: whole Dubai days, both ends included, plus the filters from the URL. */
export type Scope = {
  from: string;
  to: string;
  fromMs: number;
  toMs: number;
  today: string;
  plan?: string;
  size?: string;
  /** "Emirate|Area". */
  area?: string;
  method?: string;
  category?: string;
  subcategory?: string;
  status?: string;
  priority?: string;
};

export const PRESETS = [
  { value: "this-month", label: "This month" },
  { value: "last-month", label: "Last month" },
  { value: "last-7", label: "Last 7 days" },
  { value: "last-14", label: "Last 14 days" },
  { value: "last-30", label: "Last 30 days" },
  { value: "last-3m", label: "Last 3 months" },
  { value: "last-12m", label: "Last 12 months" },
] as const;

// Dubai keeps UTC+4 all year.
const OFFSET_MS = 4 * 3_600_000;
export const isoDay = (ms: number) => new Date(ms + OFFSET_MS).toISOString().slice(0, 10);
export const dayStartMs = (iso: string) => Date.parse(`${iso}T00:00:00+04:00`);

const monthStart = (iso: string, back = 0) => {
  const [y, m] = iso.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 - back, 1)).toISOString().slice(0, 10);
};
const monthEnd = (iso: string) => addDaysIso(monthStart(iso, -1), -1);

function presetDays(key: string | undefined, today: string): { from: string; to: string } {
  switch (key) {
    case "last-month": {
      const from = monthStart(today, 1);
      return { from, to: monthEnd(from) };
    }
    case "last-7":
      return { from: addDaysIso(today, -6), to: today };
    case "last-14":
      return { from: addDaysIso(today, -13), to: today };
    case "last-30":
      return { from: addDaysIso(today, -29), to: today };
    case "last-3m":
      return { from: monthStart(today, 2), to: today };
    case "last-12m":
      return { from: monthStart(today, 11), to: today };
    default:
      return { from: monthStart(today), to: monthEnd(today) };
  }
}

const isDay = (v: string | undefined): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
// Three years: the day-by-day series stay a bounded size.
const MAX_DAYS = 1096;

/** The area filter narrows by customers' addresses, so without customer:read it is dropped: deny by default. */
export function parseScope(search: AnalyticsSearch, now: number, permissions: readonly Permission[] = []): Scope {
  const { from: a, to: b, range, ...filters } = search;
  const today = isoDay(now);
  const custom = isDay(a) && isDay(b) && a <= b && daysBetween(a, b) < MAX_DAYS;
  const days = custom ? { from: a, to: b } : presetDays(range, today);
  if (!permissions.includes("customer:read")) delete filters.area;
  return { ...filters, ...days, today, fromMs: dayStartMs(days.from), toMs: dayStartMs(addDaysIso(days.to, 1)) - 1 };
}

/** AND-clauses for the plan, size and area filters, over an `orders` row under `alias`. */
export function orderFilter(scope: Scope, alias = "o"): SQL {
  const o = sql.raw(alias);
  const parts: SQL[] = [];
  if (scope.plan) parts.push(sql` AND ${o}.plan_key = ${scope.plan}`);
  if (scope.size) parts.push(sql` AND ${o}.tier = ${scope.size}`);
  if (scope.area) {
    parts.push(sql` AND ${o}.address_id IN (SELECT fa.id FROM customer_addresses fa
      WHERE fa.organization_id = ${o}.organization_id AND lower(fa.emirate || '|' || trim(fa.area)) = lower(${scope.area}))`);
  }
  return sql.join(parts, sql``);
}

/** The plan, size and area filters over tickets, through each ticket's order. */
export function ticketOrderFilter(scope: Scope, org: string, alias: string): SQL {
  if (!scope.plan && !scope.size && !scope.area) return sql``;
  return sql` AND ${sql.raw(alias)}.order_id IN (SELECT o.id FROM orders o WHERE o.organization_id = ${org}${orderFilter(scope)})`;
}
