import { atomic, newId } from "@foundry/database";
import { eachDate, mondayOfIso } from "@foundry/commons/util/dates";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { kitchenData } from "../kitchen/settings";
import { aed } from "./money";
import { type FoodOrder, foodCosts } from "./profitability-food";
import type { MonthlyCosts } from "./profitability-schemas";
import { orderFilter, type Scope } from "./scope";
import type { WaterfallData } from "./waterfall";

// Per order day, ex VAT, before and after what has been paid. The order of COSTS is the waterfall's.
const EARNED = ["revenue", "unpaid", "planDiscount", "coupon", "coins"] as const;
const COSTS = ["food", "packaging", "delivery", "labour", "marketing", "salaries", "other"] as const;
const FIELDS = [...EARNED, ...COSTS, "deliveries"] as const;
type Field = (typeof FIELDS)[number];
export type ProfitDay = { day: string; costs: number; profit: number } & Record<Field, number>;

export type OrderWeekRow = { orderId: string; name: string | null; deliveries: number; revenue: number; costs: number; profit: number };
export type OrderWeek = { week: string; orders: number; deliveries: number; revenue: number; costs: number; profit: number; rows: OrderWeekRow[] };
// The worst orders of a week are what staff act on; the week's totals still cover every order.
const ROWS_PER_WEEK = 100;

const COST_LABEL: Record<(typeof COSTS)[number], string> = {
  food: "Food",
  packaging: "Packaging",
  delivery: "Delivery",
  labour: "Labour",
  marketing: "Marketing",
  salaries: "Salaries",
  other: "Other",
};

const cents = (n: number) => Math.round(n * 100) / 100;
const sum = <T>(rows: readonly T[], of: (row: T) => number) => cents(rows.reduce((t, r) => t + of(r), 0));
const amount = (v: unknown) => (typeof v === "number" && v > 0 ? v : 0);

/** Rounds a day series to 2 places so that any run of it still adds up to the rounded exact total. */
export function spread(values: readonly number[]): number[] {
  let exact = 0;
  let shown = 0;
  return values.map((v) => {
    exact += v;
    const next = cents(exact);
    const part = cents(next - shown);
    shown = next;
    return part;
  });
}

type Order = FoodOrder & { customerId: string; name: string; total: number; days: number; discount: number; couponDiscount: number; coinDiscount: number; vatBps: number; paid: number };

export async function profitabilityReport(db: CrmDb, org: string, scope: Scope, show: { names: boolean }) {
  // A delivery counts once its day has come.
  const to = scope.to < scope.today ? scope.to : scope.today;
  const due = sql`FROM deliveries dl JOIN orders o ON o.id = dl.order_id AND o.organization_id = dl.organization_id
    WHERE dl.organization_id = ${org} AND dl.status = 'scheduled' AND dl.date >= ${scope.from} AND dl.date <= ${to}${orderFilter(scope)}`;
  const [deliveries, orders, settings, mealCost] = await Promise.all([
    db.all<{ date: string; orderId: string }>(sql`SELECT dl.date, dl.order_id AS orderId ${due} ORDER BY dl.date`),
    db.all<Order>(sql`SELECT o.id, o.customer_id AS customerId, c.name, o.total, o.days, o.discount, o.coupon_discount AS couponDiscount, o.coin_discount AS coinDiscount,
        o.vat_bps AS vatBps, o.meals, o.meal_size_id AS mealSizeId, mp.id AS planId, mp.key AS planKey, mp.veg_only AS vegOnly,
        (SELECT coalesce(sum(p.amount - p.refunded), 0) FROM payments p WHERE p.order_id = o.id AND p.organization_id = o.organization_id AND p.status = 'paid') AS paid
      FROM orders o
      JOIN customers c ON c.id = o.customer_id AND c.organization_id = o.organization_id
      LEFT JOIN meal_sizes m ON m.id = o.meal_size_id AND m.organization_id = o.organization_id
      LEFT JOIN plans mp ON mp.id = m.plan_id AND mp.organization_id = m.organization_id
      WHERE o.organization_id = ${org} AND o.id IN (SELECT dl.order_id ${due})`),
    kitchenData(db, org),
    foodCosts(db, org, due, scope.from, to),
  ]);
  const monthly: MonthlyCosts = {
    marketingPerMonth: amount(settings.marketingPerMonth),
    salariesPerMonth: amount(settings.salariesPerMonth),
    otherPerMonth: amount(settings.otherPerMonth),
  };
  const perStop = { packaging: amount(settings.packagingPerDay), delivery: amount(settings.deliveryPerDay), labour: amount(settings.labourPerDay) };

  const days = new Map<string, Record<Field, number>>();
  for (const day of scope.from <= to ? eachDate(scope.from, to) : []) {
    const [y, m] = day.split("-").map(Number) as [number, number];
    const inMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const row = Object.fromEntries(FIELDS.map((f) => [f, 0])) as Record<Field, number>;
    row.marketing = monthly.marketingPerMonth / inMonth;
    row.salaries = monthly.salariesPerMonth / inMonth;
    row.other = monthly.otherPerMonth / inMonth;
    days.set(day, row);
  }

  const byId = new Map(orders.map((o) => [o.id, o]));
  // One stop is one customer's one day, however many of their orders are in it.
  const stops = new Map<string, number>();
  for (const d of deliveries) {
    const key = `${byId.get(d.orderId)!.customerId}|${d.date}`;
    stops.set(key, (stops.get(key) ?? 0) + 1);
  }

  const noRecipe = new Map<string, number>();
  let noDish = 0;
  const weekly = new Map<string, Map<string, { deliveries: number; revenue: number; costs: number }>>();
  const weekStops = new Map<string, number>();
  for (const d of deliveries) {
    const order = byId.get(d.orderId)!;
    const row = days.get(d.date)!;
    const perDay = (fils: number) => (fils * 10_000) / (10_000 + order.vatBps) / Math.max(1, order.days) / 100;
    const share = order.total > 0 ? Math.min(1, Math.max(0, order.paid / order.total)) : 0;
    const value = perDay(order.total);
    row.revenue += value * share;
    row.unpaid += value * (1 - share);
    row.planDiscount += perDay(order.discount);
    row.coupon += perDay(order.couponDiscount);
    row.coins += perDay(order.coinDiscount);

    const meal = mealCost(order, d.date);
    for (const name of meal.noRecipe) noRecipe.set(name, (noRecipe.get(name) ?? 0) + 1);
    noDish += meal.noDish;
    row.food += meal.aed;

    const together = stops.get(`${order.customerId}|${d.date}`)!;
    row.deliveries += 1 / together;
    row.packaging += perStop.packaging / together;
    row.delivery += perStop.delivery / together;
    row.labour += perStop.labour / together;

    const week = mondayOfIso(d.date);
    const inWeek = weekly.get(week) ?? new Map<string, { deliveries: number; revenue: number; costs: number }>();
    weekly.set(week, inWeek);
    weekStops.set(week, (weekStops.get(week) ?? 0) + 1 / together);
    const own = inWeek.get(order.id) ?? { deliveries: 0, revenue: 0, costs: 0 };
    own.deliveries += 1;
    own.revenue += value * share;
    own.costs += meal.aed + (perStop.packaging + perStop.delivery + perStop.labour) / together;
    inWeek.set(order.id, own);
  }

  const dates = [...days.keys()];
  const rounded = Object.fromEntries(FIELDS.map((f) => [f, spread([...days.values()].map((r) => r[f]))])) as Record<Field, number[]>;
  const series: ProfitDay[] = dates.map((day, i) => {
    const row = Object.fromEntries(FIELDS.map((f) => [f, rounded[f][i]!])) as Record<Field, number>;
    const costs = sum(COSTS, (f) => row[f]);
    return { day, ...row, costs, profit: cents(row.revenue - costs) };
  });
  const total = (f: Field) => sum(series, (r) => r[f]);

  const revenue = total("revenue");
  const unpaid = total("unpaid");
  const planDiscount = total("planDiscount");
  const coupon = total("coupon");
  const coins = total("coins");
  const costParts = COSTS.map((f) => ({ label: COST_LABEL[f], value: total(f) }));
  const costs = sum(costParts, (c) => c.value);
  const profit = cents(revenue - costs);
  const count = Math.round(total("deliveries"));
  const list = cents(revenue + unpaid + planDiscount + coupon + coins);

  const waterfall: WaterfallData = {
    start: { label: "List price", value: list, fill: "var(--chart-3)" },
    steps: [
      { label: "Plan discounts", value: -planDiscount, fill: "var(--chart-4)" },
      { label: "Coupons", value: -coupon, fill: "var(--chart-1)" },
      { label: "Coins", value: -coins, fill: "var(--chart-5)" },
      { label: "Not paid", value: -unpaid, fill: "var(--chart-2)" },
      { label: "Revenue", value: revenue, total: true },
      ...costParts.map((c) => ({ label: c.label, value: -c.value })),
    ].filter((s) => s.value !== 0),
    end: { label: "Net profit", value: profit },
  };

  const weeks: OrderWeek[] = [...weekly].sort(([a], [b]) => a.localeCompare(b)).map(([week, inWeek]) => {
    const rows = [...inWeek].map(([orderId, o]) => ({
      orderId,
      name: show.names ? byId.get(orderId)!.name : null,
      deliveries: o.deliveries,
      revenue: cents(o.revenue),
      costs: cents(o.costs),
      profit: cents(o.revenue - o.costs),
    }));
    const revenue = cents([...inWeek.values()].reduce((t, o) => t + o.revenue, 0));
    const costs = cents([...inWeek.values()].reduce((t, o) => t + o.costs, 0));
    return {
      week,
      orders: rows.length,
      deliveries: Math.round(weekStops.get(week)!),
      revenue,
      costs,
      profit: cents(revenue - costs),
      rows: rows.sort((a, b) => a.profit - b.profit).slice(0, ROWS_PER_WEEK),
    };
  });

  return {
    days: series,
    kpis: {
      revenue,
      unpaid,
      list,
      discounts: cents(planDiscount + coupon + coins),
      food: total("food"),
      costs,
      profit,
      marginPct: revenue > 0 ? Math.round((profit / revenue) * 1000) / 10 : null,
      deliveries: count,
      perDelivery: count > 0 ? aed((profit * 100) / count) : null,
    },
    costParts,
    waterfall,
    weeks,
    warnings: { noRecipe: [...noRecipe].map(([name, meals]) => ({ name, meals })).sort((a, b) => b.meals - a.meals || a.name.localeCompare(b.name)), noDish },
    monthly,
  };
}

/** Writes the three monthly costs into the kitchen settings bag and leaves the other keys as they are. */
export async function saveMonthlyCosts(db: CrmDb, org: string, costs: MonthlyCosts, actor: Actor) {
  const at = Date.now();
  const data = JSON.stringify(costs);
  await atomic(db, () => [
    sql`INSERT INTO kitchen_settings (id, created_at, created_by, updated_at, updated_by, organization_id, data)
      VALUES (${newId("kst")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${data})
      ON CONFLICT(organization_id) DO UPDATE SET data = json_patch(kitchen_settings.data, excluded.data), updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    sql`INSERT INTO audit_log (id, created_at, created_by, organization_id, action, actor_id, target, data)
      SELECT ${newId("aud")}, ${at}, ${actor.userId}, ${org}, 'kitchen.monthly_costs', ${actor.userId}, ${org}, ${data}`,
  ]);
}
